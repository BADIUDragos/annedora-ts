import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { password, sessionIdentity, linkCode, register, start, type T } from "./test.setup";

const order = {
  legacyId: 1,
  userLegacyId: 7,
  items: [{ productLegacyId: 12, name: "Honey", imageUrl: "https://example.com/h.jpg", quantity: 2, priceCents: 1595 }],
  address: { address: "1 Main St", city: "Châteauguay", postalCode: "J6J 1A1" },
  option: "Shipping" as const,
  subtotalCents: 3190,
  taxCents: 0,
  shippingCents: 2000,
  totalCents: 5190,
  createdAt: 1000,
  paidAt: 1000,
};

async function importAndSignIn(t: T, legacyId: number, name: string, isStaff = false) {
  const email = `${name.toLowerCase()}@example.com`;
  await t.mutation(internal.migration.importUser, { legacyId, email, name, isStaff });
  const asked = await t.mutation(api.auth.startPasswordRecovery, { email });
  if (!asked.success) throw new Error(asked.userError.error);
  const done = await t.mutation(api.auth.completePasswordRecovery, {
    emailCode: await linkCode(t, email),
    browserSecret: asked.browserSecret,
    newPassword: password,
  });
  if (done.status !== "complete") throw new Error(done.userError.error);
  return t.withIdentity(sessionIdentity(done.tokens));
}

test("a customer sees their own orders, and nobody else's", async () => {
  const t = start();
  const anna = await importAndSignIn(t, 7, "Anna");
  const luc = await register(t, "luc@example.com", "Luc");
  await t.mutation(internal.migration.importOrders, { orders: [{ ...order, legacyId: 2 }, order] });

  expect((await anna.query(api.orders.mine, {})).map((o) => o.legacyId)).toEqual([1, 2]);
  expect(await anna.query(api.orders.byLegacyId, { legacyId: 1 })).toMatchObject({
    totalCents: 5190,
    items: order.items,
    address: order.address,
    customer: { name: "Anna", email: "anna@example.com" },
  });

  expect(await luc.query(api.orders.mine, {})).toEqual([]);
  expect(await luc.query(api.orders.byLegacyId, { legacyId: 1 })).toBeNull();
  expect(await t.query(api.orders.mine, {})).toEqual([]);
  expect(await t.query(api.orders.byLegacyId, { legacyId: 1 })).toBeNull();
});

test("staff can open any order, including one whose customer is gone", async () => {
  const t = start();
  await importAndSignIn(t, 7, "Anna");
  const owner = await importAndSignIn(t, 8, "Valentin", true);
  await t.mutation(internal.migration.importOrders, {
    orders: [order, { ...order, legacyId: 2, userLegacyId: undefined }],
  });
  expect((await owner.query(api.orders.byLegacyId, { legacyId: 1 }))?.customer.name).toBe("Anna");
  expect((await owner.query(api.orders.byLegacyId, { legacyId: 2 }))?.customer).toEqual({ name: "", email: "" });
});

test("importing stops on a missing customer or a fraction of a cent, and adds nothing", async () => {
  const t = start();
  const run = (orders: (typeof order)[]) => t.mutation(internal.migration.importOrders, { orders });
  await expect(run([order])).rejects.toThrow(/Order 1: user 7/);
  await importAndSignIn(t, 7, "Anna");
  await expect(run([order, { ...order, legacyId: 2, taxCents: 0.5 }])).rejects.toThrow(/Order 2/);
  expect(await t.run((ctx) => ctx.db.query("orders").collect())).toEqual([]);
  expect(await run([order])).toEqual({ added: 1, updated: 0 });
  expect(await run([order])).toEqual({ added: 0, updated: 1 });
});
