import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

// Stripe's account sends `payment_intent.succeeded` here.
http.route({
  path: "/stripe/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signature = request.headers.get("stripe-signature");
    if (!signature) return new Response(null, { status: 400 });
    const status = await ctx.runAction(internal.payments.webhook, { body: await request.text(), signature });
    return new Response(null, { status });
  }),
});

export default http;
