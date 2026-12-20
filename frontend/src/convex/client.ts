import { ConvexReactClient } from "convex/react";

// Django serves the shop unless VITE_USE_CONVEX is "true". `npx convex dev` writes VITE_CONVEX_URL
// on its own, so an address alone does not switch anything.
export const convex =
  import.meta.env.VITE_USE_CONVEX === "true"
    ? new ConvexReactClient(import.meta.env.VITE_CONVEX_URL)
    : null;
