import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, env, internalQuery } from "./_generated/server";
import { currentStaff } from "./model/users";

export const isStaff = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => (await currentStaff(ctx)) !== null,
});

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Lets a staff page send one photo straight to Cloudinary, into the shop's folder, within the hour.
// The secret stays here: Cloudinary checks the signature instead.
export const uploadSignature = action({
  args: {},
  returns: v.object({
    url: v.string(),
    fields: v.object({ api_key: v.string(), folder: v.string(), timestamp: v.string(), signature: v.string() }),
  }),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.photos.isStaff))) throw new ConvexError("NOT_STAFF");
    const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = env;
    if (!cloud || !key || !secret) throw new Error("The Cloudinary settings are not set.");
    const folder = env.CLOUDINARY_FOLDER ?? "media/images";
    const timestamp = String(Math.floor(Date.now() / 1000));
    // Cloudinary's rule: the signed parameters in alphabetical order, then the secret, through SHA-1.
    const digest = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(`folder=${folder}&timestamp=${timestamp}${secret}`),
    );
    return {
      url: `https://api.cloudinary.com/v1_1/${cloud}/image/upload`,
      fields: { api_key: key, folder, timestamp, signature: hex(digest) },
    };
  },
});
