/// <reference types="vite/client" />
import emailTest from "@convex-dev/auth/components/email/test";
import passwordTest from "@convex-dev/auth/components/password/test";
import authTest from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts", "!./**/*.d.ts", "!./test.setup.ts"]);

export function start() {
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  passwordTest.registerPassword(t);
  emailTest.registerEmail(t);
  // The sign-in limits count by client address, so a call needs one.
  return t.withRequestMetadata({ ip: "192.0.2.1" });
}

export const sessionIdentity = authTest.sessionIdentity;
