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

// An order keeps its own copy of what was bought and where it went, so later edits don't change it.
export const orderFields = v.object({
  legacyId: v.number(),
  userId: v.optional(v.id("users")),
  items: v.array(
    v.object({
      // Missing when the product was deleted.
      productLegacyId: v.optional(v.number()),
      name: v.string(),
      imageUrl: v.string(),
      quantity: v.number(),
      priceCents: v.number(),
    }),
  ),
  address: v.optional(v.object({ address: v.string(), city: v.string(), postalCode: v.string() })),
  option: v.union(v.literal("Shipping"), v.literal("Pick-up")),
  subtotalCents: v.number(),
  taxCents: v.number(),
  shippingCents: v.number(),
  totalCents: v.number(),
  // Dates are milliseconds in UTC. A step that has not happened has no date.
  createdAt: v.number(),
  paidAt: v.optional(v.number()),
  shippedAt: v.optional(v.number()),
  deliveredAt: v.optional(v.number()),
  cancelledAt: v.optional(v.number()),
});

export const reviewFields = v.object({
  // Only on reviews that came from Django.
  legacyId: v.optional(v.number()),
  productId: v.id("products"),
  userId: v.optional(v.id("users")),
  name: v.string(),
  rating: v.number(),
  comment: v.string(),
  createdAt: v.number(),
});

export default defineSchema({
  products: defineTable(productFields).index("by_legacyId", ["legacyId"]),

  orders: defineTable(
    orderFields.extend({
      // Only on orders placed on Convex. An order is waiting for its payment until it has
      // `paidAt` or `cancelledAt`; at `expiresAt` the payment is cancelled and the stock returned.
      paymentIntentId: v.optional(v.string()),
      expiresAt: v.optional(v.number()),
      locale: v.optional(v.union(v.literal("en"), v.literal("fr"))),
    }),
  )
    .index("by_legacyId", ["legacyId"])
    .index("by_paymentIntentId", ["paymentIntentId"])
    .index("by_userId_and_legacyId", ["userId", "legacyId"]),

  reviews: defineTable(reviewFields)
    .index("by_legacyId", ["legacyId"])
    .index("by_productId_and_createdAt", ["productId", "createdAt"])
    .index("by_productId_and_userId", ["productId", "userId"]),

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
