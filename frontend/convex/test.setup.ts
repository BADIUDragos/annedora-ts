/// <reference types="vite/client" />
import emailTest from "@convex-dev/auth/components/email/test";
import passwordTest from "@convex-dev/auth/components/password/test";
import authTest from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts", "!./**/*.d.ts", "!./test.setup.ts", "!./*.test.data.ts"]);

export function start() {
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  passwordTest.registerPassword(t);
  emailTest.registerEmail(t);
  // The sign-in limits count by client address, so a call needs one.
  return t.withRequestMetadata({ ip: "192.0.2.1" });
}

export const sessionIdentity = authTest.sessionIdentity;

export type T = ReturnType<typeof start>;

export const password = "quilt-Zebra-91-harbour";

// The code in the last link emailed to this address.
export async function linkCode(t: T, to: string) {
  const text = await t.query(internal.emails.lastUnsent, { to });
  return decodeURIComponent(text!.match(/[?&]code=([^\s&]+)/)![1]);
}

// Registers, opens the emailed link and gives a name, as the pages do. Returns the signed-in person.
export async function register(t: T, email: string, name: string) {
  const asked = await t.mutation(api.auth.signUpWithEmailPassword, { email, password });
  if (!asked.success) throw new Error(asked.userError.error);
  const done = await t.mutation(api.auth.completeSignUpWithEmailPassword, {
    emailCode: await linkCode(t, email),
    browserSecret: asked.browserSecret,
  });
  if (done.status !== "complete") throw new Error(done.userError.error);
  const person = t.withIdentity(sessionIdentity(done.tokens));
  await person.mutation(api.users.setName, { name });
  return person;
}

// Imports a Django account, then sets its password through the recovery link, as a customer would.
export async function importAndSignIn(t: T, legacyId: number, name: string, isStaff = false) {
  const email = `${name.toLowerCase()}@example.com`;
  await t.mutation(internal.migration.importUser, { legacyId, email, name, isStaff });
  const asked = await t.mutation(api.auth.startPasswordRecovery, { email });
  if (!asked.success) throw new Error(asked.userError.error);
  const done = await t.mutation(api.auth.completePasswordRecovery, {
    emailCode: await linkCode(t, email),
    browserSecret: asked.browserSecret,
    newPassword: password,
  });
  if (done.status !== "complete") throw new Error(done.userError.error);
  return t.withIdentity(sessionIdentity(done.tokens));
}
