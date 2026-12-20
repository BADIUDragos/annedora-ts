import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { honey } from "./products.test.data";
import { register, start } from "./test.setup";

const review = { productLegacyId: honey.legacyId, rating: 5, comment: " Lovely " };

async function shop() {
  const t = start();
  await t.mutation(internal.migration.importProducts, { products: [honey] });
  return t;
}

test("reviews are public, and the product's average and count follow", async () => {
  const t = await shop();
  const marie = await register(t, "marie@example.com", "Marie");
  const luc = await register(t, "luc@example.com", "Luc");
  await marie.mutation(api.reviews.add, review);
  await luc.mutation(api.reviews.add, { ...review, rating: 2, comment: "" });

  const list = await t.query(api.reviews.list, { productLegacyId: honey.legacyId });
  expect(list.map(({ name, rating, comment }) => ({ name, rating, comment }))).toEqual([
    { name: "Marie", rating: 5, comment: "Lovely" },
    { name: "Luc", rating: 2, comment: "" },
  ]);
  expect(Object.keys(list[0]).sort()).toEqual(["comment", "createdAt", "id", "name", "rating"]);
  expect(await t.query(api.products.byLegacyId, { legacyId: honey.legacyId })).toMatchObject({
    numReviews: 2,
    rating: 3.5,
  });
});

test("a second review of the same product is refused and changes nothing", async () => {
  const t = await shop();
  const marie = await register(t, "marie@example.com", "Marie");
  await marie.mutation(api.reviews.add, review);
  await expect(marie.mutation(api.reviews.add, { ...review, rating: 1 })).rejects.toThrow(/ALREADY_REVIEWED/);
  expect(await t.query(api.products.byLegacyId, { legacyId: honey.legacyId })).toMatchObject({
    numReviews: 1,
    rating: 5,
  });
});

test.each([0, 6, 4.5, -1, NaN])("a rating of %s is refused", async (rating) => {
  const marie = await register(await shop(), "marie@example.com", "Marie");
  await expect(marie.mutation(api.reviews.add, { ...review, rating })).rejects.toThrow(/NO_RATING/);
});

test("a review needs a signed-in person and a real product", async () => {
  const t = await shop();
  await expect(t.mutation(api.reviews.add, review)).rejects.toThrow(/NOT_SIGNED_IN/);
  const marie = await register(t, "marie@example.com", "Marie");
  await expect(marie.mutation(api.reviews.add, { ...review, productLegacyId: 99 })).rejects.toThrow(
    /PRODUCT_NOT_FOUND/,
  );
  expect(await t.query(api.reviews.list, { productLegacyId: 99 })).toEqual([]);
});

test("imported reviews keep their author, who cannot review again", async () => {
  const t = await shop();
  await t.mutation(internal.migration.importUser, {
    legacyId: 7,
    email: "anna@example.com",
    name: "Anna",
    isStaff: false,
  });
  const old = { legacyId: 1, productLegacyId: 12, userLegacyId: 7, name: "Anna", rating: 4, comment: "Good", createdAt: 5 };
  const run = () => t.mutation(internal.migration.importReviews, { reviews: [old] });
  expect(await run()).toEqual({ added: 1, updated: 0 });
  expect(await run()).toEqual({ added: 0, updated: 1 });
  expect(await t.query(api.reviews.list, { productLegacyId: 12 })).toMatchObject([{ name: "Anna", createdAt: 5 }]);
  await expect(
    t.mutation(internal.migration.importReviews, { reviews: [{ ...old, legacyId: 2, userLegacyId: 8 }] }),
  ).rejects.toThrow(/Review 2: user 8/);
});
