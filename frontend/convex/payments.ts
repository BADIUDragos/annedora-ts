"use node";

import { ConvexError, v } from "convex/values";
import Stripe from "stripe";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, env, internalAction } from "./_generated/server";
import { address, cartItems, locale, option } from "./checkout";

// Over fetch, so the tests can stand in for Stripe.
const stripe = () => {
  if (!env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set.");
  return new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() });
};

// Saves the order and opens its Stripe payment, for exactly the order's total. The page pays with
// the client secret; the webhook then marks the order paid.
export const start = action({
  args: { items: cartItems, option, address: v.optional(address), locale },
  returns: v.object({ clientSecret: v.string(), legacyId: v.number() }),
  handler: async (ctx, args): Promise<{ clientSecret: string; legacyId: number }> => {
    const client = stripe();
    // Typed by hand: Convex can't infer a type through a function that calls its own module.
    const order: { orderId: Id<"orders">; legacyId: number; totalCents: number } = await ctx.runMutation(internal.checkout.reserve, args);
    let intent: Stripe.PaymentIntent;
    try {
      intent = await client.paymentIntents.create(
        {
          amount: order.totalCents,
          currency: "cad",
          automatic_payment_methods: { enabled: true },
          description: `Annedora order ${order.legacyId}`,
          metadata: { orderId: order.orderId, orderNumber: String(order.legacyId) },
        },
        { idempotencyKey: `order-${order.orderId}` },
      );
    } catch (cause) {
      console.error(cause);
      await ctx.runMutation(internal.checkout.release, { orderId: order.orderId });
      throw new ConvexError("PAYMENT_UNAVAILABLE");
    }
    await ctx.runMutation(internal.checkout.attachPayment, { orderId: order.orderId, paymentIntentId: intent.id });
    return { clientSecret: intent.client_secret!, legacyId: order.legacyId };
  },
});

// Settles an order whose time ran out, or that the customer replaced. Stripe decides: a payment
// that went through marks the order paid, even if its webhook never came.
const settle = async (paymentIntentId: string) => {
  const client = stripe();
  let intent = await client.paymentIntents.retrieve(paymentIntentId);
  if (intent.status !== "succeeded" && intent.status !== "processing" && intent.status !== "canceled") {
    try {
      intent = await client.paymentIntents.cancel(paymentIntentId);
    } catch {
      // It changed meanwhile, most likely paid. Look again.
      intent = await client.paymentIntents.retrieve(paymentIntentId);
    }
  }
  return intent;
};

export const expire = internalAction({
  args: { orderId: v.id("orders") },
  returns: v.null(),
  handler: async (ctx, { orderId }) => {
    const { waiting, paymentIntentId } = await ctx.runQuery(internal.checkout.payment, { orderId });
    if (!waiting) return null;
    if (!paymentIntentId) {
      await ctx.runMutation(internal.checkout.release, { orderId });
      return null;
    }
    const intent = await settle(paymentIntentId);
    if (intent.status === "succeeded") {
      await ctx.runMutation(internal.checkout.markPaid, {
        paymentIntentId,
        amountCents: intent.amount_received,
        currency: intent.currency,
      });
    } else if (intent.status === "processing") {
      // Some banks take a while. Ask again later.
      await ctx.scheduler.runAfter(10 * 60_000, internal.payments.expire, { orderId });
    } else {
      await ctx.runMutation(internal.checkout.release, { orderId });
    }
    return null;
  },
});

// For an order the customer replaced. Its stock is already back.
export const cancelPayment = internalAction({
  args: { orderId: v.id("orders") },
  returns: v.null(),
  handler: async (ctx, { orderId }) => {
    const { paymentIntentId } = await ctx.runQuery(internal.checkout.payment, { orderId });
    if (!paymentIntentId) return null;
    const intent = await settle(paymentIntentId);
    if (intent.status === "succeeded") {
      await ctx.runMutation(internal.checkout.markPaid, {
        paymentIntentId,
        amountCents: intent.amount_received,
        currency: intent.currency,
      });
    }
    return null;
  },
});

// Stripe's message, checked against the webhook secret. Returns the HTTP status to answer.
export const webhook = internalAction({
  args: { body: v.string(), signature: v.string() },
  returns: v.number(),
  handler: async (ctx, { body, signature }) => {
    if (!env.STRIPE_WEBHOOK_SECRET) throw new Error("STRIPE_WEBHOOK_SECRET is not set.");
    let event: Stripe.Event;
    try {
      event = Stripe.webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch {
      return 400;
    }
    if (event.type === "payment_intent.succeeded") {
      const intent = event.data.object;
      await ctx.runMutation(internal.checkout.markPaid, {
        paymentIntentId: intent.id,
        amountCents: intent.amount_received,
        currency: intent.currency,
      });
    }
    return 200;
  },
});
