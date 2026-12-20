import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

// The signed-in person, or null. The caller never says who they are: the session does.
export const currentUser = async (ctx: QueryCtx): Promise<Doc<"users"> | null> => {
  const userId = await getAuthUserId<"users">(ctx);
  return userId && (await ctx.db.get("users", userId));
};

// For mutations. A query returns nothing instead, because signing out reruns the queries on screen.
export const requireUser = async (ctx: QueryCtx): Promise<Doc<"users">> => {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("NOT_SIGNED_IN");
  return user;
};

// Staff, or null. For queries, like currentUser.
export const currentStaff = async (ctx: QueryCtx): Promise<Doc<"users"> | null> => {
  const user = await currentUser(ctx);
  return user?.isStaff ? user : null;
};

// For every staff mutation. The pages hide staff tools from customers, but only this keeps them out.
export const requireStaff = async (ctx: QueryCtx): Promise<Doc<"users">> => {
  const user = await requireUser(ctx);
  if (!user.isStaff) throw new ConvexError("NOT_STAFF");
  return user;
};
