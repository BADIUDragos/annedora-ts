import { components, internal } from "../_generated/api";
import { env, type MutationCtx } from "../_generated/server";

// Both take the same arguments. The type of Resend's function also names its component, hence the cast.
type SendEmail = typeof components.resend.lib.sendEmail;
export const sendEmail: SendEmail = env.RESEND_API_KEY
  ? components.resend.lib.sendEmail
  : (internal.emails.keepUnsent as unknown as SendEmail);

export const apiKey = env.RESEND_API_KEY ?? "";
export const from = `Annedora <${env.SENDER_EMAIL ?? "no-reply@annedora.test"}>`;

// Queues one email. It goes out only if the mutation that calls this commits.
export const deliver = async (
  ctx: MutationCtx,
  email: { to: string; subject: string; text: string },
): Promise<void> => {
  await ctx.runMutation(sendEmail, {
    options: { apiKey, initialBackoffMs: 30_000, retryAttempts: 5, testMode: false },
    from,
    to: [email.to],
    subject: email.subject,
    text: email.text,
  });
};
