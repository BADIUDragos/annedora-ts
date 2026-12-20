import { v } from "convex/values";
import { components } from "./_generated/api";
import { query } from "./_generated/server";
import { currentUser } from "./model/users";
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
