import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, env, internalMutation } from "./_generated/server";
import { deliver } from "./model/sender";

const form = v.object({
  name: v.string(),
  email: v.string(),
  address: v.string(),
  surfaceArea: v.string(),
  produce: v.string(),
});

const maxLength = { name: 100, email: 254, address: 255, surfaceArea: 100, produce: 255 };

// A pollination request from the contact page. Anyone can send one, so Google's reCAPTCHA has to
// vouch for the visitor first.
export const send = action({
  args: { form, recaptchaToken: v.string() },
  returns: v.null(),
  handler: async (ctx, { form, recaptchaToken }) => {
    const fields = Object.keys(maxLength) as (keyof typeof maxLength)[];
    const fits = fields.every((key) => form[key].trim() && form[key].length <= maxLength[key]);
    if (!fits || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) throw new ConvexError("INVALID_FORM");
    if (!env.RECAPTCHA_SECRET_KEY) throw new Error("RECAPTCHA_SECRET_KEY is not set.");

    const response = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: env.RECAPTCHA_SECRET_KEY, response: recaptchaToken }),
    });
    const { success } = (await response.json()) as { success?: boolean };
    if (success !== true) throw new ConvexError("CAPTCHA_FAILED");
    await ctx.runMutation(internal.contact.email, { form });
    return null;
  },
});

export const email = internalMutation({
  args: { form },
  returns: v.null(),
  handler: async (ctx, { form }) => {
    if (!env.SHOP_EMAIL) throw new Error("SHOP_EMAIL is not set.");
    await deliver(ctx, {
      to: env.SHOP_EMAIL,
      subject: `Pollination service for ${form.name.replace(/\s+/g, " ").trim()}`,
      text: [
        `Name: ${form.name}`,
        `Email: ${form.email}`,
        `Address: ${form.address}`,
        `Surface Area: ${form.surfaceArea}`,
        `Produce: ${form.produce}`,
      ].join("\n"),
    });
    return null;
  },
});
