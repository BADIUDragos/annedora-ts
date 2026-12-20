import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { honey } from "./products.test.data";
import { importAndSignIn, password, register, start, type T } from "./test.setup";

const fields = {
  name: " Candle ",
  frenchName: "Chandelle",
  imageUrl: "https://res.cloudinary.com/shop/image/upload/v1/media/images/candle.jpg",
  category: "candles" as const,
  description: "Beeswax",
  frenchDescription: "Cire d'abeille",
  priceCents: 1800,
  countInStock: 5,
  collectsTax: true,
};

const paidOrder = {
  legacyId: 1,
  userLegacyId: 7,
  items: [{ productLegacyId: 12, name: "Honey", imageUrl: honey.imageUrl, quantity: 2, priceCents: 1595 }],
  address: { address: "1 Main St", city: "Châteauguay", postalCode: "J6J 1A1" },
  option: "Shipping" as const,
  subtotalCents: 3190,
  taxCents: 0,
  shippingCents: 1500,
  totalCents: 4690,
  createdAt: 1000,
  paidAt: 1000,
};

const setUp = async () => {
  const t = start();
  await t.mutation(internal.migration.importProducts, { products: [honey] });
  const owner = await importAndSignIn(t, 1, "Valentin", true);
  const anna = await importAndSignIn(t, 7, "Anna");
  return { t, owner, anna };
};

const emails = (t: T, to: string) =>
  t.run((ctx) => ctx.db.query("unsentEmails").withIndex("by_to", (q) => q.eq("to", to)).collect());

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("customers and visitors get no staff tools", async () => {
  const { t, anna } = await setUp();
  await t.mutation(internal.migration.importOrders, { orders: [paidOrder] });
  for (const who of [anna, t]) {
    expect(await who.query(api.orders.all, {})).toEqual([]);
    expect(await who.query(api.users.list, {})).toEqual([]);
    await expect(who.mutation(api.products.create, fields)).rejects.toThrow(/NOT_STAFF|NOT_SIGNED_IN/);
    await expect(who.mutation(api.products.update, { legacyId: 12, ...fields })).rejects.toThrow(/NOT_STAFF|NOT_SIGNED_IN/);
    await expect(who.mutation(api.products.remove, { legacyId: 12 })).rejects.toThrow(/NOT_STAFF|NOT_SIGNED_IN/);
    await expect(who.mutation(api.orders.markShipped, { legacyId: 1 })).rejects.toThrow(/NOT_STAFF|NOT_SIGNED_IN/);
    await expect(who.action(api.photos.uploadSignature, {})).rejects.toThrow(/NOT_STAFF/);
  }
  const annaId = (await anna.query(api.users.me, {}))!.id;
  await expect(anna.mutation(api.users.update, { id: annaId, name: "Anna", isStaff: true })).rejects.toThrow(/NOT_STAFF/);
  expect(await anna.query(api.users.get, { id: annaId })).toBeNull();
  expect(await t.query(api.products.byLegacyId, { legacyId: 12 })).toMatchObject({ name: "Honey" });
});

test("staff add, change and remove products, and past orders keep what was bought", async () => {
  const { t, owner, anna } = await setUp();
  await t.mutation(internal.migration.importOrders, { orders: [paidOrder] });
  const legacyId = await owner.mutation(api.products.create, fields);
  expect(legacyId).toBe(13);
  expect(await t.query(api.products.byLegacyId, { legacyId })).toMatchObject({ name: "Candle", rating: 0, numReviews: 0 });

  await owner.mutation(api.products.update, { legacyId: 12, ...fields, name: "Wildflower honey", priceCents: 1700 });
  expect(await t.query(api.products.byLegacyId, { legacyId: 12 })).toMatchObject({ name: "Wildflower honey", priceCents: 1700, rating: 0 });
  expect((await anna.query(api.orders.byLegacyId, { legacyId: 1 }))?.items[0]).toMatchObject({ name: "Honey", priceCents: 1595 });

  for (const bad of [{ priceCents: 17.5 }, { countInStock: -1 }, { name: " " }, { imageUrl: "https://example.com/x.jpg" }]) {
    await expect(owner.mutation(api.products.create, { ...fields, ...bad })).rejects.toThrow(/INVALID_PRODUCT/);
  }
  await expect(owner.mutation(api.products.update, { legacyId: 99, ...fields })).rejects.toThrow(/PRODUCT_NOT_FOUND/);

  await anna.mutation(api.reviews.add, { productLegacyId: 12, rating: 5, comment: "Good" });
  await owner.mutation(api.products.remove, { legacyId: 12 });
  expect(await t.query(api.products.byLegacyId, { legacyId: 12 })).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("reviews").collect())).toEqual([]);
  expect((await anna.query(api.orders.byLegacyId, { legacyId: 1 }))?.items).toHaveLength(1);
});

test("staff see paid orders and mark them shipped and delivered, with one email each", async () => {
  const { t, owner, anna } = await setUp();
  await t.mutation(internal.migration.importOrders, {
    orders: [paidOrder, { ...paidOrder, legacyId: 2, paidAt: undefined }],
  });
  expect(await owner.query(api.orders.all, {})).toEqual([
    { legacyId: 1, customerName: "Anna", totalCents: 4690, paidAt: 1000 },
  ]);
  const before = (await emails(t, "anna@example.com")).length;

  await owner.mutation(api.orders.markShipped, { legacyId: 1 });
  await owner.mutation(api.orders.markShipped, { legacyId: 1 });
  const shipped = await anna.query(api.orders.byLegacyId, { legacyId: 1 });
  expect(shipped?.shippedAt).toEqual(expect.any(Number));
  expect(shipped?.deliveredAt).toBeUndefined();

  await owner.mutation(api.orders.markDelivered, { legacyId: 1 });
  const delivered = await anna.query(api.orders.byLegacyId, { legacyId: 1 });
  expect(delivered?.shippedAt).toBe(shipped?.shippedAt);
  expect(delivered?.deliveredAt).toEqual(expect.any(Number));

  const sent = (await emails(t, "anna@example.com")).slice(before).map((e) => e.subject);
  expect(sent).toEqual(["Your order 1 was shipped", "Your order 1 was delivered"]);
  await expect(owner.mutation(api.orders.markShipped, { legacyId: 2 })).rejects.toThrow(/ORDER_NOT_FOUND/);
  await expect(owner.mutation(api.orders.markDelivered, { legacyId: 3 })).rejects.toThrow(/ORDER_NOT_FOUND/);
});

test("staff manage accounts, but can't lock themselves out", async () => {
  const { t, owner, anna } = await setUp();
  const luc = await register(t, "luc@example.com", "Luc");
  await luc.mutation(api.reviews.add, { productLegacyId: 12, rating: 4, comment: "Nice" });
  const list = await owner.query(api.users.list, {});
  expect(list.map((u) => [u.name, u.email, u.isStaff])).toEqual([
    ["Luc", "luc@example.com", false],
    ["Anna", "anna@example.com", false],
    ["Valentin", "valentin@example.com", true],
  ]);
  const [lucId, annaId, ownerId] = list.map((u) => u.id);
  expect(await owner.query(api.users.get, { id: "not-an-id" })).toBeNull();
  expect(await owner.query(api.users.get, { id: annaId })).toMatchObject({ name: "Anna" });

  await owner.mutation(api.users.update, { id: annaId, name: "Anna-Marie", isStaff: true });
  expect(await anna.query(api.users.me, {})).toMatchObject({ name: "Anna-Marie", isStaff: true });
  await expect(owner.mutation(api.users.update, { id: annaId, name: "<b>", isStaff: true })).rejects.toThrow(/INVALID_NAME/);
  await expect(owner.mutation(api.users.update, { id: ownerId, name: "Valentin", isStaff: false })).rejects.toThrow(/NOT_YOURSELF/);
  await owner.mutation(api.users.update, { id: ownerId, name: "Valentin P", isStaff: true });
  await expect(owner.mutation(api.users.remove, { id: ownerId })).rejects.toThrow(/NOT_YOURSELF/);

  await owner.mutation(api.users.remove, { id: lucId });
  expect(await luc.query(api.users.me, {})).toBeNull();
  const signIn = await t.mutation(api.auth.signInWithEmailPassword, { email: "luc@example.com", password });
  expect(signIn).toMatchObject({ status: "error", userError: { error: "USER_NOT_FOUND" } });
  expect((await t.query(api.reviews.list, { productLegacyId: 12 })).map((r) => r.name)).toEqual(["Luc"]);
  // The address is free again.
  await register(t, "luc@example.com", "Luc");
});

test("a photo upload is signed for the shop's folder, and only for staff", async () => {
  const { owner } = await setUp();
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "shop");
  vi.stubEnv("CLOUDINARY_API_KEY", "123");
  vi.stubEnv("CLOUDINARY_API_SECRET", "secret");
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  const { url, fields: signed } = await owner.action(api.photos.uploadSignature, {});
  expect(url).toBe("https://api.cloudinary.com/v1_1/shop/image/upload");
  expect(signed).toMatchObject({ api_key: "123", folder: "media/images" });
  // Worked out apart: sha1("folder=media/images&timestamp=1800000000secret").
  expect(signed).toMatchObject({ timestamp: "1800000000", signature: "7728adf88606d37fa0e2520dbd3e4f3e72f17ebe" });
});
