import { v } from "convex/values";
import { query } from "./_generated/server";
import schema from "./schema";

const product = schema.doc("products");

// Far above the size of the catalogue. It only stops a runaway read.
const maxProducts = 1000;

export const list = query({
  args: {},
  returns: v.array(product),
  handler: async (ctx) => await ctx.db.query("products").withIndex("by_legacyId").take(maxProducts),
});

export const byLegacyId = query({
  args: { legacyId: v.number() },
  returns: v.union(product, v.null()),
  handler: async (ctx, { legacyId }) =>
    await ctx.db
      .query("products")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
      .unique(),
});
