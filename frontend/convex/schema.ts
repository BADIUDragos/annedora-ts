import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const productCategory = v.union(
  v.literal("honey"),
  v.literal("candles"),
  v.literal("soaps"),
  v.literal("other"),
  v.literal("materials"),
  v.literal("events"),
);

// What an import supplies. `legacyId` is the number Django gave the record, so old links still work.
export const productFields = v.object({
  legacyId: v.number(),
  name: v.string(),
  frenchName: v.string(),
  imageUrl: v.string(),
  category: productCategory,
  description: v.string(),
  frenchDescription: v.string(),
  rating: v.number(),
  numReviews: v.number(),
  // Money is whole cents. Convex has no decimal type.
  priceCents: v.number(),
  countInStock: v.number(),
  collectsTax: v.boolean(),
});

export default defineSchema({
  products: defineTable(productFields).index("by_legacyId", ["legacyId"]),

  // Emails, passwords and sessions are in the Convex Auth components, not here.
  users: defineTable({
    legacyId: v.optional(v.number()),
    name: v.string(),
    isStaff: v.boolean(),
  }).index("by_legacyId", ["legacyId"]),

  // See emails.ts. Empty on a deployment that sends real email.
  unsentEmails: defineTable({ to: v.string(), subject: v.string(), text: v.string() }).index("by_to", [
    "to",
  ]),
});
