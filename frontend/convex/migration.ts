// Brings Django's records over. All internal: run with `npx convex run`, never from a browser.
// Each can be run again: a record that is already here is updated, not added twice.
import { createFunctionHandle } from "convex/server";
import { v, type Infer } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { orderFields, productFields, reviewFields } from "./schema";

export const importProducts = internalMutation({
  args: { products: v.array(productFields) },
  returns: v.object({ added: v.number(), updated: v.number() }),
  handler: async (ctx, { products }) => {
    let added = 0;
    for (const product of products) {
      const { legacyId, priceCents, countInStock } = product;
      if (![legacyId, priceCents, countInStock].every((n) => Number.isInteger(n) && n >= 0)) {
        throw new Error(`Product ${legacyId} has a price, stock or id that is not a whole number.`);
      }
      const existing = await ctx.db
        .query("products")
        .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
        .unique();
      if (existing) {
        await ctx.db.replace("products", existing._id, product);
      } else {
        await ctx.db.insert("products", product);
        added++;
      }
    }
    return { added, updated: products.length - added };
  },
});

// Adds one account with its email already verified. The person sets a password from the reset
// page, so only whoever receives mail at the address can get in.
// Convex Auth allows 20 of these an hour from one address. Past that, run the rest an hour later.
export const importUser = internalMutation({
  args: { legacyId: v.number(), email: v.string(), name: v.string(), isStaff: v.boolean() },
  returns: v.object({ userId: v.id("users"), added: v.boolean() }),
  handler: async (ctx, { legacyId, email, name, isStaff }) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
      .unique();
    if (existing) {
      await ctx.db.patch("users", existing._id, { name, isStaff });
      return { userId: existing._id, added: false };
    }

    const userId = await ctx.db.insert("users", { legacyId, name, isStaff });

    // Convex Auth only records an address that passes its own email check. This runs that check
    // and answers it here, in one transaction: if any step fails, nothing is written.
    const { signUp } = components.authEmail.challenge;
    const started = await ctx.runMutation(signUp._internal_dangerous_start, {
      userId,
      email,
      url: `${env.SITE_URL ?? "http://localhost:5173"}/validate-email`,
      emailSender: {
        kind: "resend",
        sendEmailHandle: await createFunctionHandle(internal.emails.keepUnsent),
        from: "import",
        apiKey: "",
        initialBackoffMs: 0,
        retryAttempts: 0,
      },
    });
    if (!started.success) throw new Error(`User ${legacyId}: ${started.userError.error}`);
    const kept = await ctx.db
      .query("unsentEmails")
      .withIndex("by_to", (q) => q.eq("to", email))
      .order("desc")
      .first();
    const code = kept?.text.match(/[?&]code=([^\s&]+)/)?.[1];
    if (!kept || !code) throw new Error(`User ${legacyId}: no verification code.`);
    await ctx.db.delete("unsentEmails", kept._id);
    const completed = await ctx.runMutation(signUp.complete, {
      emailCode: decodeURIComponent(code),
      browserSecret: started.browserSecret,
    });
    if (!completed.success) throw new Error(`User ${legacyId}: ${completed.userError.error}`);

    // A password nobody knows. Signing in to an account that has none is a server error, so without
    // this a customer who has not reset theirs would see a crash instead of "wrong password".
    const locked = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
      userId,
      password: `${crypto.randomUUID()}${crypto.randomUUID()}`,
      minimumLength: 72,
    });
    if (!locked.success) throw new Error(`User ${legacyId}: ${locked.userError.error}`);

    // Convex Auth keeps the list of user ids it may sign in.
    await ctx.runMutation(components.auth.public.markUserIdCreated, { userId });
    return { userId, added: true };
  },
});

// Stops the import rather than adding a record whose customer is missing.
const importedUserId = async (ctx: MutationCtx, record: string, legacyId?: number) => {
  if (legacyId === undefined) return undefined;
  const user = await ctx.db
    .query("users")
    .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
    .unique();
  if (!user) throw new Error(`${record}: user ${legacyId} has not been imported.`);
  return user._id;
};

// Run after the users and products. A product's rating and review count come with the product.
export const importReviews = internalMutation({
  args: {
    reviews: v.array(
      reviewFields.omit("legacyId", "productId", "userId").extend({
        legacyId: v.number(),
        productLegacyId: v.number(),
        userLegacyId: v.optional(v.number()),
      }),
    ),
  },
  returns: v.object({ added: v.number(), updated: v.number() }),
  handler: async (ctx, { reviews }) => {
    let added = 0;
    for (const { productLegacyId, userLegacyId, ...review } of reviews) {
      const product = await ctx.db
        .query("products")
        .withIndex("by_legacyId", (q) => q.eq("legacyId", productLegacyId))
        .unique();
      if (!product) {
        throw new Error(`Review ${review.legacyId}: product ${productLegacyId} has not been imported.`);
      }
      const userId = await importedUserId(ctx, `Review ${review.legacyId}`, userLegacyId);
      const row = { ...review, productId: product._id, userId };
      const existing = await ctx.db
        .query("reviews")
        .withIndex("by_legacyId", (q) => q.eq("legacyId", review.legacyId))
        .unique();
      if (existing) {
        await ctx.db.replace("reviews", existing._id, row);
      } else {
        await ctx.db.insert("reviews", row);
        added++;
      }
    }
    return { added, updated: reviews.length - added };
  },
});

const money = ["subtotalCents", "taxCents", "shippingCents", "totalCents"] as const;

// Run after the users.
export const importOrders = internalMutation({
  args: {
    orders: v.array(orderFields.omit("userId").extend({ userLegacyId: v.optional(v.number()) })),
  },
  returns: v.object({ added: v.number(), updated: v.number() }),
  handler: async (ctx, { orders }) => {
    let added = 0;
    for (const { userLegacyId, ...order } of orders) {
      const amounts = [...money.map((key) => order[key]), ...order.items.map((item) => item.priceCents)];
      if (!amounts.every((cents) => Number.isInteger(cents) && cents >= 0)) {
        throw new Error(`Order ${order.legacyId} has an amount that is not whole cents.`);
      }
      const userId = await importedUserId(ctx, `Order ${order.legacyId}`, userLegacyId);
      const row: Infer<typeof orderFields> = { ...order, userId };
      const existing = await ctx.db
        .query("orders")
        .withIndex("by_legacyId", (q) => q.eq("legacyId", order.legacyId))
        .unique();
      if (existing) {
        await ctx.db.replace("orders", existing._id, row);
      } else {
        await ctx.db.insert("orders", row);
        added++;
      }
    }
    return { added, updated: orders.length - added };
  },
});

// Reads back one table in the shape the Django export wrote it, for the import script to compare
// record by record. Only records that came from Django, which have a legacy id.
const maxRead = 4000;

const readAll = async <T extends "users" | "products" | "reviews" | "orders">(ctx: QueryCtx, table: T) => {
  const rows = (await ctx.db.query(table).take(maxRead + 1)) as Doc<T>[];
  if (rows.length > maxRead) throw new Error(`More than ${maxRead} ${table}: read them in parts.`);
  return rows.filter((row) => row.legacyId !== undefined);
};

// A record as it was written, without the fields Convex adds and the given links.
const plain = (doc: object, ...links: string[]) =>
  Object.fromEntries(Object.entries(doc).filter(([key]) => !key.startsWith("_") && !links.includes(key)));

const legacyIds = async (ctx: QueryCtx, table: "users" | "products") =>
  new Map((await readAll(ctx, table)).map((row) => [row._id as Id<"users" | "products">, row.legacyId!]));

export const imported = internalQuery({
  args: { table: v.union(v.literal("users"), v.literal("products"), v.literal("reviews"), v.literal("orders")) },
  returns: v.array(v.any()),
  handler: async (ctx, { table }) => {
    if (table === "users") {
      return await Promise.all(
        (await readAll(ctx, "users")).map(async ({ legacyId, name, isStaff, _id }) => ({
          legacyId,
          email: await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId: _id }),
          name,
          isStaff,
        })),
      );
    }
    if (table === "products") {
      return (await readAll(ctx, "products")).map((product) => plain(product));
    }
    const users = await legacyIds(ctx, "users");
    if (table === "reviews") {
      const products = await legacyIds(ctx, "products");
      return (await readAll(ctx, "reviews")).map((review) => ({
        ...plain(review, "productId", "userId"),
        productLegacyId: products.get(review.productId),
        ...(review.userId && { userLegacyId: users.get(review.userId) }),
      }));
    }
    return (await readAll(ctx, "orders")).map((order) => ({
      ...plain(order, "userId"),
      ...(order.userId && { userLegacyId: users.get(order.userId) }),
    }));
  },
});
