import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isValidName } from "./model/names";
import { currentStaff, currentUser, requireStaff, requireUser } from "./model/users";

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

// Far above the shop's customers. The staff page sorts and pages them itself.
const maxUsers = 2000;

const account = v.object({
  id: v.id("users"),
  name: v.string(),
  email: v.string(),
  isStaff: v.boolean(),
  createdAt: v.number(),
});

const withEmail = async (ctx: QueryCtx, user: Doc<"users">) => ({
  id: user._id,
  name: user.name,
  email: (await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId: user._id })) ?? "",
  isStaff: user.isStaff,
  createdAt: user._creationTime,
});

export const list = query({
  args: {},
  returns: v.array(account),
  handler: async (ctx) => {
    if (!(await currentStaff(ctx))) return [];
    const users = await ctx.db.query("users").order("desc").take(maxUsers);
    return await Promise.all(users.map((user) => withEmail(ctx, user)));
  },
});

// Ids come from the address bar, so a wrong one is "not found", not an error.
export const get = query({
  args: { id: v.string() },
  returns: v.union(account, v.null()),
  handler: async (ctx, { id }) => {
    if (!(await currentStaff(ctx))) return null;
    const userId = ctx.db.normalizeId("users", id);
    const user = userId && (await ctx.db.get("users", userId));
    return user ? await withEmail(ctx, user) : null;
  },
});

const other = async (ctx: QueryCtx, id: Id<"users">) => {
  const staff = await requireStaff(ctx);
  // Staff can't lock themselves out. Another staff member can.
  if (staff._id === id) throw new ConvexError("NOT_YOURSELF");
  const user = await ctx.db.get("users", id);
  if (!user) throw new ConvexError("ACCOUNT_NOT_FOUND");
  return user;
};

// The email address stays: Convex Auth has no way to change it yet.
export const update = mutation({
  args: { id: v.id("users"), name: v.string(), isStaff: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { id, name, isStaff }) => {
    const staff = await requireStaff(ctx);
    if (!isValidName(name)) throw new ConvexError("INVALID_NAME");
    const user = staff._id === id ? staff : await other(ctx, id);
    if (staff._id === id && !isStaff) throw new ConvexError("NOT_YOURSELF");
    await ctx.db.patch("users", user._id, { name: name.trim(), isStaff });
    return null;
  },
});

// Removes the account and its email, so nobody can sign in to it. Its orders and reviews stay,
// with the name they were placed under.
export const remove = mutation({
  args: { id: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const user = await other(ctx, id);
    await ctx.runMutation(components.authEmail.verifiedEmails.deleteUser, { userId: user._id });
    await ctx.db.delete("users", user._id);
    return null;
  },
});
