/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as checkout from "../checkout.js";
import type * as contact from "../contact.js";
import type * as emails from "../emails.js";
import type * as http from "../http.js";
import type * as migration from "../migration.js";
import type * as model_names from "../model/names.js";
import type * as model_prices from "../model/prices.js";
import type * as model_sender from "../model/sender.js";
import type * as model_users from "../model/users.js";
import type * as orders from "../orders.js";
import type * as payments from "../payments.js";
import type * as photos from "../photos.js";
import type * as products from "../products.js";
import type * as reviews from "../reviews.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  checkout: typeof checkout;
  contact: typeof contact;
  emails: typeof emails;
  http: typeof http;
  migration: typeof migration;
  "model/names": typeof model_names;
  "model/prices": typeof model_prices;
  "model/sender": typeof model_sender;
  "model/users": typeof model_users;
  orders: typeof orders;
  payments: typeof payments;
  photos: typeof photos;
  products: typeof products;
  reviews: typeof reviews;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authEmail: import("@convex-dev/auth/components/email/_generated/component.js").ComponentApi<"authEmail">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
};
