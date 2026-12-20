import Stripe from "stripe";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { priceOrder } from "./model/prices";
import { honey } from "./products.test.data";
import { register, start, type T } from "./test.setup";

const candle = { ...honey, legacyId: 13, name: "Candle", frenchName: "Chandelle", priceCents: 2000, countInStock: 1, collectsTax: true };
const shop = "shop@example.com";
const webhookSecret = "whsec_test";
const address = { address: " 1 Main St ", city: "Châteauguay", postalCode: "j6j 1a1" };

interface Intent {
  id: string;
  object: "payment_intent";
  amount: number;
  amount_received: number;
  currency: string;
  status: string;
  client_secret: string;
}

// Answers the three Stripe calls checkout makes, and remembers the payments.
const fakeStripe = () => {
  const intents = new Map<string, Intent>();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname === "/v1/payment_intents" && init?.method === "POST") {
      const body = new URLSearchParams(String(init.body));
      const id = `pi_${intents.size + 1}`;
      const intent: Intent = {
        id,
        object: "payment_intent",
        amount: Number(body.get("amount")),
        amount_received: 0,
        currency: body.get("currency")!,
        status: "requires_payment_method",
        client_secret: `${id}_secret_x`,
      };
      intents.set(id, intent);
      return Response.json(intent);
    }
    const [, id, cancel] = pathname.match(/^\/v1\/payment_intents\/(\w+)(\/cancel)?$/) ?? [];
    const intent = id && intents.get(id);
    if (!intent) return Response.json({ error: { message: "No such payment" } }, { status: 404 });
    if (cancel) {
      if (intent.status === "succeeded") {
        return Response.json({ error: { type: "invalid_request_error", message: "Already paid" } }, { status: 400 });
      }
      intent.status = "canceled";
    }
    return Response.json(intent);
  });
  vi.stubGlobal("fetch", fetch);
  // The card goes through at Stripe. Its webhook is sent separately.
  const pay = (id: string) => Object.assign(intents.get(id)!, { status: "succeeded", amount_received: intents.get(id)!.amount });
  return { intents, pay };
};

const event = (type: string, object: object) => JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
const sendWebhook = (t: T, payload: string, secret = webhookSecret) =>
  t.fetch("/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret }) },
    body: payload,
  });

const setUp = async () => {
  const t = start();
  await t.mutation(internal.migration.importProducts, { products: [honey, candle] });
  const anna = await register(t, "anna@example.com", "Anna");
  return { t, anna };
};

const stock = async (t: T) =>
  Object.fromEntries((await t.run((ctx) => ctx.db.query("products").collect())).map((p) => [p.name, p.countInStock]));
const order = (t: T, legacyId: number) =>
  t.run((ctx) => ctx.db.query("orders").withIndex("by_legacyId", (q) => q.eq("legacyId", legacyId)).unique());
const emailsTo = (t: T, to: string) =>
  t.run((ctx) => ctx.db.query("unsentEmails").withIndex("by_to", (q) => q.eq("to", to)).collect());

const cart = { items: [{ productLegacyId: 12, quantity: 2 }, { productLegacyId: 13, quantity: 1 }], option: "Shipping" as const, address, locale: "fr" as const };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("SHOP_EMAIL", shop);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", webhookSecret);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("tax is on every taxed unit and on shipping, and shipping is free from $100", () => {
  const lines = [
    { priceCents: 1595, quantity: 2, collectsTax: false },
    { priceCents: 2000, quantity: 3, collectsTax: true },
  ];
  // (6000 + 1500) x 14.975% = 1123.125
  expect(priceOrder(lines, "Shipping")).toEqual({ subtotalCents: 9190, taxCents: 1123, shippingCents: 1500, totalCents: 11813 });
  expect(priceOrder(lines, "Pick-up")).toMatchObject({ shippingCents: 0, taxCents: 899 });
  expect(priceOrder([{ ...lines[0], quantity: 7 }], "Shipping")).toMatchObject({ shippingCents: 0, taxCents: 0 });
});

test("the price comes from the database, and the quote names what is short", async () => {
  const { anna } = await setUp();
  expect(await anna.query(api.checkout.quote, { items: cart.items, option: "Shipping" })).toEqual({
    subtotalCents: 5190,
    shippingCents: 1500,
    taxCents: 524,
    totalCents: 7214,
    shortages: [],
  });
  const tooMany = [{ productLegacyId: 13, quantity: 1 }, { productLegacyId: 13, quantity: 1 }];
  expect((await anna.query(api.checkout.quote, { items: tooMany, option: "Pick-up" })).shortages).toEqual([
    { productLegacyId: 13, name: "Candle", frenchName: "Chandelle", left: 1 },
  ]);
  const gone = [{ productLegacyId: 99, quantity: 1 }];
  expect(await anna.query(api.checkout.quote, { items: gone, option: "Pick-up" })).toMatchObject({
    totalCents: 0,
    shortages: [{ productLegacyId: 99, name: "", frenchName: "", left: 0 }],
  });
});

test("a paid order: stock is held, then Stripe's signed webhook marks it paid, once", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  const { clientSecret, legacyId } = await anna.action(api.payments.start, cart);
  expect(clientSecret).toBe("pi_1_secret_x");
  expect(stripe.intents.get("pi_1")).toMatchObject({ amount: 7214, currency: "cad" });
  expect(await stock(t)).toEqual({ Honey: 2, Candle: 0 });
  const waiting = await anna.query(api.orders.byLegacyId, { legacyId });
  expect(waiting?.paidAt).toBeUndefined();
  expect(waiting).toMatchObject({
    totalCents: 7214,
    address: { address: "1 Main St", city: "Châteauguay", postalCode: "J6J 1A1" },
  });
  expect(await anna.query(api.orders.mine, {})).toEqual([]);

  const paid = event("payment_intent.succeeded", stripe.pay("pi_1"));
  expect((await sendWebhook(t, paid, "whsec_someone_else")).status).toBe(400);
  expect((await order(t, legacyId))?.paidAt).toBeUndefined();

  expect((await sendWebhook(t, paid)).status).toBe(200);
  expect((await sendWebhook(t, paid)).status).toBe(200);
  expect((await anna.query(api.orders.mine, {})).map((o) => o.legacyId)).toEqual([legacyId]);
  const [confirmation] = await emailsTo(t, "anna@example.com").then((all) => all.filter((e) => e.subject.includes("commande")));
  expect(confirmation.text).toContain("Total: $72.14");
  expect(await emailsTo(t, shop)).toHaveLength(1);
  expect(await stock(t)).toEqual({ Honey: 2, Candle: 0 });
});

test("starting again cancels the earlier checkout and its payment", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  const first = await anna.action(api.payments.start, cart);
  const second = await anna.action(api.payments.start, { ...cart, option: "Pick-up" });
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
  expect(stripe.intents.get("pi_1")?.status).toBe("canceled");
  expect((await order(t, first.legacyId))?.cancelledAt).toBeDefined();
  expect(await anna.query(api.orders.byLegacyId, { legacyId: first.legacyId })).toBeNull();
  expect(await stock(t)).toEqual({ Honey: 2, Candle: 0 });
  expect(second.legacyId).toBe(first.legacyId + 1);
});

test("the last item goes to whoever starts paying first", async () => {
  const { t, anna } = await setUp();
  fakeStripe();
  const luc = await register(t, "luc@example.com", "Luc");
  await anna.action(api.payments.start, cart);
  await expect(luc.action(api.payments.start, cart)).rejects.toThrow(/OUT_OF_STOCK/);
});

test("a checkout left unpaid gives its stock back when its time runs out", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  const { legacyId } = await anna.action(api.payments.start, cart);
  // A declined card changes nothing: the customer may try another one.
  expect((await sendWebhook(t, event("payment_intent.payment_failed", stripe.intents.get("pi_1")!))).status).toBe(200);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(stripe.intents.get("pi_1")?.status).toBe("canceled");
  expect((await order(t, legacyId))?.cancelledAt).toBeDefined();
  expect(await stock(t)).toEqual({ Honey: 4, Candle: 1 });
});

test("a payment that goes through as the time runs out still counts", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  // The webhook never came: the expiry asks Stripe and finds it paid.
  const quiet = await anna.action(api.payments.start, cart);
  stripe.pay("pi_1");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await order(t, quiet.legacyId))?.paidAt).toBeDefined();
  expect(await stock(t)).toEqual({ Honey: 2, Candle: 0 });

  // The webhook came after the order was cancelled: it stands, and the shop is told.
  const luc = await register(t, "luc@example.com", "Luc");
  const late = await luc.action(api.payments.start, { ...cart, items: [{ productLegacyId: 12, quantity: 1 }] });
  await t.mutation(internal.checkout.release, { orderId: (await order(t, late.legacyId))!._id });
  expect(await stock(t)).toEqual({ Honey: 2, Candle: 0 });
  await sendWebhook(t, event("payment_intent.succeeded", stripe.pay("pi_2")));
  expect(await luc.query(api.orders.byLegacyId, { legacyId: late.legacyId })).toMatchObject({ paidAt: expect.any(Number) });
  expect(await stock(t)).toEqual({ Honey: 1, Candle: 0 });
  expect((await emailsTo(t, shop)).at(-1)?.text).toMatch(/after its time ran out/);
});

test("a payment for another amount doesn't mark the order paid", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  const { legacyId } = await anna.action(api.payments.start, cart);
  const intent = { ...stripe.pay("pi_1"), amount_received: 100 };
  vi.spyOn(console, "error").mockImplementation(() => {});
  await sendWebhook(t, event("payment_intent.succeeded", intent));
  expect((await order(t, legacyId))?.paidAt).toBeUndefined();
});

test("checkout refuses visitors, odd quantities and a missing address", async () => {
  const { t, anna } = await setUp();
  const stripe = fakeStripe();
  await expect(t.action(api.payments.start, cart)).rejects.toThrow(/NOT_SIGNED_IN/);
  for (const quantity of [0, 1.5, 100]) {
    await expect(anna.action(api.payments.start, { ...cart, items: [{ productLegacyId: 12, quantity }] })).rejects.toThrow(/INVALID_CART/);
  }
  await expect(anna.action(api.payments.start, { ...cart, items: [{ productLegacyId: 99, quantity: 1 }] })).rejects.toThrow(/PRODUCT_NOT_FOUND/);
  await expect(anna.action(api.payments.start, { ...cart, address: undefined })).rejects.toThrow(/ADDRESS_REQUIRED/);
  await expect(anna.action(api.payments.start, { ...cart, address: { ...address, city: " " } })).rejects.toThrow(/ADDRESS_REQUIRED/);
  expect(stripe.intents.size).toBe(0);
  expect(await stock(t)).toEqual({ Honey: 4, Candle: 1 });
  // Pick-up needs no address.
  await expect(anna.action(api.payments.start, { ...cart, option: "Pick-up", address: undefined })).resolves.toBeDefined();
});
