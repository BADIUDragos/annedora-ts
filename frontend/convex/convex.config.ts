import authEmail from "@convex-dev/auth/components/email/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import auth from "@convex-dev/auth/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";
import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Without a key no email is sent: emails.ts keeps it in a private table instead.
    RESEND_API_KEY: v.optional(v.string()),
    SENDER_EMAIL: v.optional(v.string()),
    // The shop's address, which emailed links open.
    SITE_URL: v.optional(v.string()),
    // Where the contact form goes. The form refuses to send without this and the reCAPTCHA secret.
    SHOP_EMAIL: v.optional(v.string()),
    RECAPTCHA_SECRET_KEY: v.optional(v.string()),
    // Stripe's keys. Checkout refuses to start without the secret one.
    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_PUBLISHABLE_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    // Where staff upload product photos. The folder defaults to Django's, media/images.
    CLOUDINARY_CLOUD_NAME: v.optional(v.string()),
    CLOUDINARY_API_KEY: v.optional(v.string()),
    CLOUDINARY_API_SECRET: v.optional(v.string()),
    CLOUDINARY_FOLDER: v.optional(v.string()),
  },
});

app.use(auth);
app.use(authPassword);
app.use(authEmail);
app.use(resend);

export default app;
