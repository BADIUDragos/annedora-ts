import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { query } from "./_generated/server";

// The signed-in person, or null. The caller never says who they are: the session does.
export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      id: v.id("users"),
      name: v.string(),
      email: v.union(v.string(), v.null()),
      isStaff: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId<"users">(ctx);
    const user = userId && (await ctx.db.get("users", userId));
    if (!user) return null;
    const email = await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, {
      userId: user._id,
    });
    return { id: user._id, name: user.name, email, isStaff: user.isStaff };
  },
});
