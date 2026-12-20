import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./model/users";

const maxReviews = 500;
const maxCommentLength = 2000;

// Oldest first. Who wrote a review stays private, except for the name they chose.
export const list = query({
  args: { productLegacyId: v.number() },
  returns: v.array(
    v.object({
      id: v.id("reviews"),
      name: v.string(),
      rating: v.number(),
      comment: v.string(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { productLegacyId }) => {
    const product = await ctx.db
      .query("products")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", productLegacyId))
      .unique();
    if (!product) return [];
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_productId_and_createdAt", (q) => q.eq("productId", product._id))
      .take(maxReviews);
    return reviews.map(({ _id, name, rating, comment, createdAt }) => ({
      id: _id,
      name,
      rating,
      comment,
      createdAt,
    }));
  },
});

// One review per person per product. The product's average and count change in the same transaction.
export const add = mutation({
  args: { productLegacyId: v.number(), rating: v.number(), comment: v.string() },
  returns: v.null(),
  handler: async (ctx, { productLegacyId, rating, comment }) => {
    const user = await requireUser(ctx);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ConvexError("NO_RATING");
    if (comment.length > maxCommentLength) throw new ConvexError("COMMENT_TOO_LONG");
    const product = await ctx.db
      .query("products")
      .withIndex("by_legacyId", (q) => q.eq("legacyId", productLegacyId))
      .unique();
    if (!product) throw new ConvexError("PRODUCT_NOT_FOUND");
    const earlier = await ctx.db
      .query("reviews")
      .withIndex("by_productId_and_userId", (q) => q.eq("productId", product._id).eq("userId", user._id))
      .first();
    if (earlier) throw new ConvexError("ALREADY_REVIEWED");

    await ctx.db.insert("reviews", {
      productId: product._id,
      userId: user._id,
      name: user.name,
      rating,
      comment: comment.trim(),
      createdAt: Date.now(),
    });
    const numReviews = product.numReviews + 1;
    await ctx.db.patch("products", product._id, {
      numReviews,
      rating: (product.rating * product.numReviews + rating) / numReviews,
    });
    return null;
  },
});
