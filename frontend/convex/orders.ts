import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { env, mutation, query, type MutationCtx } from "./_generated/server";
import { deliver } from "./model/sender";
import { currentStaff, currentUser, requireStaff } from "./model/users";
import { orderFields } from "./schema";

const maxOrders = 200;

const orderView = orderFields
  .omit("userId", "cancelledAt")
  .extend({ customer: v.object({ name: v.string(), email: v.string() }) });

// The signed-in person's latest paid orders, oldest first.
export const mine = query({
  args: {},
  returns: v.array(
    v.object({
      legacyId: v.number(),
      customerName: v.string(),
      totalCents: v.number(),
      paidAt: v.optional(v.number()),
      shippedAt: v.optional(v.number()),
      deliveredAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const orders = await ctx.db
      .query("orders")
      .withIndex("by_userId_and_legacyId", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(maxOrders);
    return orders
      .filter((order) => order.paidAt !== undefined)
      .reverse()
      .map(({ legacyId, totalCents, paidAt, shippedAt, deliveredAt }) => ({
      legacyId,
      customerName: user.name,
      totalCents,
      paidAt,
      shippedAt,
      deliveredAt,
    }));
  },
});

// For its owner and for staff. Anyone else gets the same answer as for an order that doesn't exist,
// so trying numbers reveals nothing.
export const byLegacyId = query({
  args: { legacyId: v.number() },
  returns: v.union(orderView, v.null()),
  handler: async (ctx, { legacyId }) => {
    const user = await currentUser(ctx);
    if (!user) return null;
    const order = await ctx.db
      .query("orders")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
      .unique();
    if (!order || (order.userId !== user._id && !user.isStaff)) return null;
    // A checkout that was never paid, once its time ran out or the customer started again.
    if (order.cancelledAt !== undefined && order.paidAt === undefined && !user.isStaff) return null;

    const { userId } = order;
    const owner = userId && (await ctx.db.get("users", userId));
    const email =
      userId && (await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId }));
    return {
      legacyId: order.legacyId,
      customer: { name: owner?.name ?? "", email: email ?? "" },
      items: order.items,
      address: order.address,
      option: order.option,
      subtotalCents: order.subtotalCents,
      taxCents: order.taxCents,
      shippingCents: order.shippingCents,
      totalCents: order.totalCents,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      shippedAt: order.shippedAt,
      deliveredAt: order.deliveredAt,
    };
  },
});

// Far above what the shop takes. The staff page sorts and filters them itself.
const maxStaffOrders = 5000;

// Every paid order, newest first, for staff.
export const all = query({
  args: {},
  returns: v.array(
    v.object({
      legacyId: v.number(),
      customerName: v.string(),
      totalCents: v.number(),
      paidAt: v.optional(v.number()),
      shippedAt: v.optional(v.number()),
      deliveredAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    if (!(await currentStaff(ctx))) return [];
    const orders = await ctx.db.query("orders").withIndex("by_legacyId").order("desc").take(maxStaffOrders);
    const names = new Map<string, string>();
    const rows = [];
    for (const order of orders) {
      if (order.paidAt === undefined) continue;
      const { userId } = order;
      if (userId && !names.has(userId)) names.set(userId, (await ctx.db.get("users", userId))?.name ?? "");
      rows.push({
        legacyId: order.legacyId,
        customerName: userId ? names.get(userId)! : "",
        totalCents: order.totalCents,
        paidAt: order.paidAt,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
      });
    }
    return rows;
  },
});

const paidOrder = async (ctx: MutationCtx, legacyId: number) => {
  await requireStaff(ctx);
  const order = await ctx.db
    .query("orders")
    .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
    .unique();
  if (!order || order.paidAt === undefined) throw new ConvexError("ORDER_NOT_FOUND");
  return order;
};

const tellCustomer = async (ctx: MutationCtx, order: Doc<"orders">, step: "shipped" | "delivered") => {
  const email =
    order.userId && (await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId: order.userId }));
  if (!email) return;
  const fr = order.locale === "fr";
  const pickUp = order.option === "Pick-up";
  const what = {
    shipped: fr ? "a été envoyée" : "was shipped",
    delivered: pickUp ? (fr ? "a été ramassée" : "was picked up") : fr ? "a été livrée" : "was delivered",
  }[step];
  const subject = fr ? `Votre commande ${order.legacyId} ${what}` : `Your order ${order.legacyId} ${what}`;
  await deliver(ctx, {
    to: email,
    subject,
    text: [`${subject}.`, "", fr ? "Merci !" : "Thank you!", "", `${env.SITE_URL ?? ""}/orders/${order.legacyId}`].join("\n"),
  });
};

// Doing it again changes nothing and sends nothing.
export const markShipped = mutation({
  args: { legacyId: v.number() },
  returns: v.null(),
  handler: async (ctx, { legacyId }) => {
    const order = await paidOrder(ctx, legacyId);
    if (order.shippedAt !== undefined) return null;
    await ctx.db.patch("orders", order._id, { shippedAt: Date.now() });
    await tellCustomer(ctx, order, "shipped");
    return null;
  },
});

// Also marks it shipped, as Django did: a picked-up order is never shipped first.
export const markDelivered = mutation({
  args: { legacyId: v.number() },
  returns: v.null(),
  handler: async (ctx, { legacyId }) => {
    const order = await paidOrder(ctx, legacyId);
    if (order.deliveredAt !== undefined) return null;
    const now = Date.now();
    await ctx.db.patch("orders", order._id, { shippedAt: order.shippedAt ?? now, deliveredAt: now });
    await tellCustomer(ctx, order, "delivered");
    return null;
  },
});
