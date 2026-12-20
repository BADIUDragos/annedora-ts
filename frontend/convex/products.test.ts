import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { honey } from "./products.test.data";
import { start } from "./test.setup";

const candle = { ...honey, legacyId: 3, name: "Candle", category: "candles" as const };

test("anyone can read products, in the order of their old numbers", async () => {
  const t = start();
  await t.mutation(internal.migration.importProducts, { products: [honey, candle] });
  expect((await t.query(api.products.list, {})).map((p) => p.legacyId)).toEqual([3, 12]);
  expect(await t.query(api.products.byLegacyId, { legacyId: 12 })).toMatchObject(honey);
  expect(await t.query(api.products.byLegacyId, { legacyId: 99 })).toBeNull();
});

test("importing again updates a product instead of adding it twice", async () => {
  const t = start();
  await t.mutation(internal.migration.importProducts, { products: [honey, candle] });
  const before = await t.query(api.products.byLegacyId, { legacyId: 12 });
  const result = await t.mutation(internal.migration.importProducts, {
    products: [{ ...honey, priceCents: 1700 }],
  });
  expect(result).toEqual({ added: 0, updated: 1 });
  const after = await t.query(api.products.byLegacyId, { legacyId: 12 });
  expect(after).toMatchObject({ _id: before?._id, priceCents: 1700 });
  expect(await t.query(api.products.list, {})).toHaveLength(2);
});

test("a price that is not whole cents stops the import, and nothing is written", async () => {
  const t = start();
  await expect(
    t.mutation(internal.migration.importProducts, { products: [honey, { ...candle, priceCents: 15.95 }] }),
  ).rejects.toThrow(/Product 3/);
  expect(await t.query(api.products.list, {})).toEqual([]);
});
