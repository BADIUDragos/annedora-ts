import { setupEmailPassword } from "@convex-dev/auth/methods/email-password/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { env, internalMutation } from "./_generated/server";

const siteUrl = env.SITE_URL ?? "http://localhost:5173";

// Both take the same arguments. The type of Resend's function also names its component, hence the cast.
type SendEmail = typeof components.resend.lib.sendEmail;
const sendEmail: SendEmail = env.RESEND_API_KEY
  ? components.resend.lib.sendEmail
  : (internal.emails.keepUnsent as unknown as SendEmail);

const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession, isAuthenticated } = auth;

// Registration is not exported, so it is not deployed. It comes with the account pages.
export const {
  signInWithEmailPassword,
  changePassword,
  startPasswordRecovery,
  checkPasswordRecovery,
  completePasswordRecovery,
} = setupEmailPassword(auth, {
  component: components.authEmail,
  passwordComponent: components.authPassword,
  emailSender: {
    kind: "resend",
    sendEmail,
    apiKey: env.RESEND_API_KEY ?? "",
    from: `Annedora <${env.SENDER_EMAIL ?? "no-reply@annedora.test"}>`,
  },
  urls: {
    signUp: `${siteUrl}/validate-email`,
    changeEmail: `${siteUrl}/confirm-email-change`,
    recovery: `${siteUrl}/reset-password`,
  },
}).attachUserCallbacks({ createUser: internal.auth.createUser });

export const createUser = internalMutation({
  args: { method: v.object({ name: v.literal("emailPassword"), profile: v.object({}) }) },
  returns: v.id("users"),
  handler: async () => {
    throw new Error("Registration is not on Convex yet.");
  },
});
