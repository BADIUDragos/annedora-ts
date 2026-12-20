import { ConvexError, v, type Infer } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireStaff } from "./model/users";
import schema, { productCategory } from "./schema";

const product = schema.doc("products");

// Far above the size of the catalogue. It only stops a runaway read.
const maxProducts = 1000;
// Far above what one product gets.
const maxReviewsDeleted = 4000;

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

// What staff can change. The rating comes from reviews, and the number from Django or the next free one.
const editableFields = v.object({
  name: v.string(),
  frenchName: v.string(),
  imageUrl: v.string(),
  category: productCategory,
  description: v.string(),
  frenchDescription: v.string(),
  priceCents: v.number(),
  countInStock: v.number(),
  collectsTax: v.boolean(),
});
const editable = editableFields.fields;
type Editable = Infer<typeof editableFields>;

const maxNameLength = 200;
const maxDescriptionLength = 5000;

// Photos live on Cloudinary, uploaded by the staff page with a signature from photos.ts.
const photoHost = "https://res.cloudinary.com/";

const clean = (fields: Editable): Editable => {
  const product = {
    ...fields,
    name: fields.name.trim(),
    frenchName: fields.frenchName.trim(),
    description: fields.description.trim(),
    frenchDescription: fields.frenchDescription.trim(),
  };
  const fits =
    product.name &&
    product.frenchName &&
    product.name.length <= maxNameLength &&
    product.frenchName.length <= maxNameLength &&
    product.description.length <= maxDescriptionLength &&
    product.frenchDescription.length <= maxDescriptionLength &&
    Number.isInteger(product.priceCents) &&
    product.priceCents >= 0 &&
    product.priceCents <= 10_000_000 &&
    Number.isInteger(product.countInStock) &&
    product.countInStock >= 0 &&
    product.countInStock <= 1_000_000 &&
    (product.imageUrl === "" || product.imageUrl.startsWith(photoHost));
  if (!fits) throw new ConvexError("INVALID_PRODUCT");
  return product;
};

const find = async (ctx: QueryCtx, legacyId: number) => {
  const product = await ctx.db
    .query("products")
    .withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId))
    .unique();
  if (!product) throw new ConvexError("PRODUCT_NOT_FOUND");
  return product;
};

export const create = mutation({
  args: editable,
  returns: v.number(),
  handler: async (ctx, fields) => {
    await requireStaff(ctx);
    const last = await ctx.db.query("products").withIndex("by_legacyId").order("desc").first();
    const legacyId = (last?.legacyId ?? 0) + 1;
    await ctx.db.insert("products", { ...clean(fields), legacyId, rating: 0, numReviews: 0 });
    return legacyId;
  },
});

// Orders keep their own copy of what was bought, so editing a product never changes a past order.
export const update = mutation({
  args: { legacyId: v.number(), ...editable },
  returns: v.null(),
  handler: async (ctx, { legacyId, ...fields }) => {
    await requireStaff(ctx);
    const product = await find(ctx, legacyId);
    await ctx.db.patch("products", product._id, clean(fields));
    return null;
  },
});

// Its reviews go with it. A checkout waiting to be paid keeps its price; its stock has nowhere to return.
export const remove = mutation({
  args: { legacyId: v.number() },
  returns: v.null(),
  handler: async (ctx, { legacyId }) => {
    await requireStaff(ctx);
    const product = await find(ctx, legacyId);
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_productId_and_createdAt", (q) => q.eq("productId", product._id))
      .take(maxReviewsDeleted);
    for (const review of reviews) await ctx.db.delete("reviews", review._id);
    await ctx.db.delete("products", product._id);
    return null;
  },
});
