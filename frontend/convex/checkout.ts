import { ConvexError, v, type Infer } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { env, internalMutation, internalQuery, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { priceOrder } from "./model/prices";
import { deliver } from "./model/sender";
import { requireUser } from "./model/users";

// The browser sends only what it wants. Prices, tax and stock come from the database.
export const cartItems = v.array(v.object({ productLegacyId: v.number(), quantity: v.number() }));
export const option = v.union(v.literal("Shipping"), v.literal("Pick-up"));
export const address = v.object({ address: v.string(), city: v.string(), postalCode: v.string() });
export const locale = v.union(v.literal("en"), v.literal("fr"));

// Long enough for a card that asks the bank to confirm.
export const paymentMinutes = 30;
const maxLines = 50;
const maxQuantity = 99;
const maxAddressLength = 200;

const prices = {
  subtotalCents: v.number(),
  taxCents: v.number(),
  shippingCents: v.number(),
  totalCents: v.number(),
};
const shortage = v.object({ productLegacyId: v.number(), name: v.string(), frenchName: v.string(), left: v.number() });

type CartItems = Infer<typeof cartItems>;

// One line per product, with the product, or null if it was deleted. Refuses what the pages never send.
const loadCart = async (ctx: QueryCtx, items: CartItems) => {
  const quantities = new Map<number, number>();
  for (const { productLegacyId, quantity } of items) {
    if (!Number.isInteger(quantity) || quantity < 1) throw new ConvexError("INVALID_CART");
    quantities.set(productLegacyId, (quantities.get(productLegacyId) ?? 0) + quantity);
  }
  if (quantities.size === 0 || quantities.size > maxLines) throw new ConvexError("INVALID_CART");
  const lines = [];
  for (const [legacyId, quantity] of quantities) {
    if (quantity > maxQuantity) throw new ConvexError("INVALID_CART");
    const product = await ctx.db
      .query("products")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
      .unique();
    lines.push({ legacyId, product, quantity });
  }
  return lines;
};

type Cart = Awaited<ReturnType<typeof loadCart>>;

const inStock = (cart: Cart) => cart.flatMap(({ product, quantity }) => (product ? [{ product, quantity }] : []));

const price = (cart: Cart, chosen: Infer<typeof option>) =>
  priceOrder(
    inStock(cart).map(({ product, quantity }) => ({
      priceCents: product.priceCents,
      quantity,
      collectsTax: product.collectsTax,
    })),
    chosen,
  );

// A deleted product has no name here. The page has it in the cart.
const shortages = (cart: Cart) =>
  cart
    .filter(({ product, quantity }) => !product || product.countInStock < quantity)
    .map(({ legacyId, product }) => ({
      productLegacyId: legacyId,
      name: product?.name ?? "",
      frenchName: product?.frenchName ?? "",
      left: Math.max(product?.countInStock ?? 0, 0),
    }));

// What the cart costs now, and what is short. The payment step shows this.
export const quote = query({
  args: { items: cartItems, option },
  returns: v.object({ ...prices, shortages: v.array(shortage) }),
  handler: async (ctx, { items, option }) => {
    const cart = await loadCart(ctx, items);
    return { ...price(cart, option), shortages: shortages(cart) };
  },
});

export const stripeKey = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async () => env.STRIPE_PUBLISHABLE_KEY ?? null,
});

const isWaiting = (order: Doc<"orders">) => order.paidAt === undefined && order.cancelledAt === undefined;

const changeStock = async (ctx: MutationCtx, order: Doc<"orders">, sign: 1 | -1) => {
  for (const item of order.items) {
    if (item.productLegacyId === undefined) continue;
    const product = await ctx.db
      .query("products")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", item.productLegacyId!))
      .unique();
    if (product) {
      await ctx.db.patch("products", product._id, { countInStock: product.countInStock + sign * item.quantity });
    }
  }
};

// Returns the stock of an order that was never paid. Its Stripe payment is cancelled separately.
const cancel = async (ctx: MutationCtx, order: Doc<"orders">) => {
  await changeStock(ctx, order, 1);
  await ctx.db.patch("orders", order._id, { cancelledAt: Date.now(), expiresAt: undefined });
};

const cleanAddress = (given: Infer<typeof address>) => {
  const clean = {
    address: given.address.trim(),
    city: given.city.trim(),
    postalCode: given.postalCode.trim().toUpperCase(),
  };
  const fits = Object.values(clean).every((part) => part && part.length <= maxAddressLength);
  if (!fits) throw new ConvexError("ADDRESS_REQUIRED");
  return clean;
};

// Saves the order, waiting for its payment, and holds its stock. One customer has one such order
// at a time: starting again, from a second tab or a second click, cancels the earlier one.
export const reserve = internalMutation({
  // Run from the customer's own action, so the session says who they are.
  args: {
    items: cartItems,
    option,
    address: v.optional(address),
    locale,
  },
  returns: v.object({ orderId: v.id("orders"), legacyId: v.number(), totalCents: v.number() }),
  handler: async (ctx, { items, option, address: given, locale }) => {
    const userId = (await requireUser(ctx))._id;
    const earlier = await ctx.db
      .query("orders")
      .withIndex("by_userId_and_legacyId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(5);
    for (const order of earlier.filter(isWaiting)) {
      await cancel(ctx, order);
      if (order.paymentIntentId) {
        await ctx.scheduler.runAfter(0, internal.payments.cancelPayment, { orderId: order._id });
      }
    }

    const loaded = await loadCart(ctx, items);
    if (loaded.some(({ product }) => !product)) throw new ConvexError("PRODUCT_NOT_FOUND");
    if (shortages(loaded).length > 0) throw new ConvexError("OUT_OF_STOCK");
    const cart = inStock(loaded);
    // Pick-up orders keep the address too, as on Django.
    const orderAddress = given ? cleanAddress(given) : undefined;
    if (option === "Shipping" && !orderAddress) throw new ConvexError("ADDRESS_REQUIRED");

    for (const { product, quantity } of cart) {
      await ctx.db.patch("products", product._id, { countInStock: product.countInStock - quantity });
    }
    const last = await ctx.db.query("orders").withIndex("by_legacyId").order("desc").first();
    const legacyId = (last?.legacyId ?? 0) + 1;
    const now = Date.now();
    const expiresAt = now + paymentMinutes * 60_000;
    const amounts = price(loaded, option);
    const orderId = await ctx.db.insert("orders", {
      legacyId,
      userId,
      items: cart.map(({ product, quantity }) => ({
        productLegacyId: product.legacyId,
        name: product.name,
        imageUrl: product.imageUrl,
        quantity,
        priceCents: product.priceCents,
      })),
      address: orderAddress,
      option,
      ...amounts,
      createdAt: now,
      expiresAt,
      locale,
    });
    await ctx.scheduler.runAt(expiresAt, internal.payments.expire, { orderId });
    return { orderId, legacyId, totalCents: amounts.totalCents };
  },
});

export const attachPayment = internalMutation({
  args: { orderId: v.id("orders"), paymentIntentId: v.string() },
  returns: v.null(),
  handler: async (ctx, { orderId, paymentIntentId }) => {
    await ctx.db.patch("orders", orderId, { paymentIntentId });
    return null;
  },
});

// For the payment steps that run outside a transaction.
export const payment = internalQuery({
  args: { orderId: v.id("orders") },
  returns: v.object({ waiting: v.boolean(), paymentIntentId: v.optional(v.string()) }),
  handler: async (ctx, { orderId }) => {
    const order = await ctx.db.get("orders", orderId);
    if (!order) throw new Error(`Order ${orderId} doesn't exist.`);
    return { waiting: isWaiting(order), paymentIntentId: order.paymentIntentId };
  },
});

// After its Stripe payment can no longer be taken. Does nothing to a paid order.
export const release = internalMutation({
  args: { orderId: v.id("orders") },
  returns: v.null(),
  handler: async (ctx, { orderId }) => {
    const order = await ctx.db.get("orders", orderId);
    if (order && isWaiting(order)) await cancel(ctx, order);
    return null;
  },
});

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const lines = (order: Doc<"orders">) =>
  order.items.map((item) => `${item.quantity} x ${item.name}  ${money(item.priceCents * item.quantity)}`);

const totals = (order: Doc<"orders">, fr: boolean) => [
  `${fr ? "Sous-total" : "Subtotal"}: ${money(order.subtotalCents)}`,
  `${fr ? "Livraison" : "Shipping"}: ${money(order.shippingCents)}`,
  `${fr ? "Taxes" : "Tax"}: ${money(order.taxCents)}`,
  `Total: ${money(order.totalCents)}`,
];

const whereTo = (order: Doc<"orders">) =>
  order.address ? `${order.address.address}, ${order.address.city}, ${order.address.postalCode}, Canada` : "";

const sendOrderEmails = async (ctx: MutationCtx, order: Doc<"orders">, note: string | null) => {
  const fr = order.locale === "fr";
  const site = env.SITE_URL ?? "";
  const email =
    order.userId && (await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId: order.userId }));
  const customer = order.userId && (await ctx.db.get("users", order.userId));
  if (email) {
    await deliver(ctx, {
      to: email,
      subject: fr ? `Confirmation de la commande ${order.legacyId}` : `Order ${order.legacyId} confirmation`,
      text: [
        fr ? `Merci pour votre commande, ${customer?.name ?? ""} !` : `Thank you for your order, ${customer?.name ?? ""}!`,
        "",
        ...lines(order),
        "",
        ...totals(order, fr),
        "",
        order.option === "Shipping"
          ? `${fr ? "Livraison à" : "Shipping to"}: ${whereTo(order)}`
          : fr
            ? "Nous vous écrirons quand la commande sera prête à ramasser."
            : "We'll write to you when the order is ready to pick up.",
        "",
        `${site}/orders/${order.legacyId}`,
      ].join("\n"),
    });
  }
  if (env.SHOP_EMAIL) {
    await deliver(ctx, {
      to: env.SHOP_EMAIL,
      subject: `Comanda noua ${order.legacyId}`,
      text: [
        ...(note ? [note, ""] : []),
        `${customer?.name ?? ""} <${email ?? ""}>`,
        `${order.option}: ${whereTo(order)}`,
        "",
        ...lines(order),
        "",
        ...totals(order, false),
        "",
        `${site}/orders/${order.legacyId}`,
      ].join("\n"),
    });
  }
};

// Only Stripe's word, checked by the webhook or by asking Stripe, makes an order paid.
// A repeated message changes nothing.
export const markPaid = internalMutation({
  args: { paymentIntentId: v.string(), amountCents: v.number(), currency: v.string() },
  returns: v.union(v.literal("paid"), v.literal("already paid"), v.literal("unknown"), v.literal("wrong amount")),
  handler: async (ctx, { paymentIntentId, amountCents, currency }) => {
    const order = await ctx.db
      .query("orders")
      .withIndex("by_paymentIntentId", (q) => q.eq("paymentIntentId", paymentIntentId))
      .unique();
    if (!order) return "unknown";
    if (order.paidAt !== undefined) return "already paid";
    if (amountCents !== order.totalCents || currency.toLowerCase() !== "cad") {
      console.error(`Order ${order.legacyId}: Stripe took ${amountCents} ${currency}, not ${order.totalCents} cad.`);
      return "wrong amount";
    }
    // Paid just after it expired: the customer has paid, so the order stands, even if that
    // leaves too little stock. The shop's email says so.
    const late = order.cancelledAt !== undefined;
    if (late) await changeStock(ctx, order, -1);
    await ctx.db.patch("orders", order._id, { paidAt: Date.now(), cancelledAt: undefined, expiresAt: undefined });
    await sendOrderEmails(
      ctx,
      { ...order, cancelledAt: undefined },
      late ? "Paid after its time ran out. Check the stock before sending it." : null,
    );
    return "paid";
  },
});
