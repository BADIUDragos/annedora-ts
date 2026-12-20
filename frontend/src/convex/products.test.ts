import { describe, expect, it } from "vitest";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { toProductState } from "./products";

const product: Doc<"products"> = {
  _id: "p1" as Id<"products">,
  _creationTime: 0,
  legacyId: 12,
  name: "Honey",
  frenchName: "Miel",
  imageUrl: "https://example.com/honey.jpg",
  category: "honey",
  description: "Wildflower",
  frenchDescription: "Fleurs sauvages",
  rating: 0,
  numReviews: 0,
  priceCents: 1595,
  countInStock: 4,
  collectsTax: false,
};

describe("toProductState", () => {
  it.each([
    [1595, "15.95"],
    [1500, "15.00"],
    [5, "0.05"],
  ])("shows %i cents as %s", (priceCents, price) => {
    expect(toProductState({ ...product, priceCents }).price).toBe(price);
  });

  it("uses the old number as the id, so links and carts still match", () => {
    expect(toProductState(product).id).toBe(12);
  });
});
