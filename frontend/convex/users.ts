import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { isValidName } from "./model/names";
import { currentUser, requireUser } from "./model/users";

// The signed-in person, or null.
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
    const user = await currentUser(ctx);
    if (!user) return null;
    const email = await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, {
      userId: user._id,
    });
    return { id: user._id, name: user.name, email, isStaff: user.isStaff };
  },
});

export const setName = mutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    const user = await requireUser(ctx);
    if (!isValidName(name)) throw new ConvexError("INVALID_NAME");
    await ctx.db.patch("users", user._id, { name: name.trim() });
    return null;
  },
});
