import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

// Stands in for Resend on a deployment with no RESEND_API_KEY, and while accounts are imported.
// It keeps the email in a table that only this project's own tools can read. Never log an email:
// a development deployment sends its logs to the browser, and a reset link opens an account.
export const keepUnsent = internalMutation({
  // What Convex Auth gives a sender: the arguments of `@convex-dev/resend`'s `lib.sendEmail`.
  args: {
    options: v.any(),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.optional(v.string()),
    text: v.optional(v.string()),
    html: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { to, subject, text }) =>
    await ctx.db.insert("unsentEmails", { to: to[0], subject: subject ?? "", text: text ?? "" }),
});

// Read the last one with `npx convex run emails:lastUnsent '{"to":"someone@example.com"}'`.
export const lastUnsent = internalQuery({
  args: { to: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { to }) => {
    const email = await ctx.db
      .query("unsentEmails")
      .withIndex("by_to", (q) => q.eq("to", to))
      .order("desc")
      .first();
    return email?.text ?? null;
  },
});
