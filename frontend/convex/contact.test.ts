import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { start } from "./test.setup";

const form = {
  name: "Marie\nTremblay",
  email: "marie@example.com",
  address: "1 Main St",
  surfaceArea: "4 acres",
  produce: "Apples",
};
const shop = "shop@example.com";

const google = (success: boolean) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ success }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

beforeEach(() => {
  vi.stubEnv("SHOP_EMAIL", shop);
  vi.stubEnv("RECAPTCHA_SECRET_KEY", "test-secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("a request reaches the shop once Google vouches for the visitor", async () => {
  const fetch = google(true);
  const t = start();
  await t.action(api.contact.send, { form, recaptchaToken: "token" });
  expect(String(fetch.mock.calls[0][1]?.body)).toBe("secret=test-secret&response=token");
  const email = await t.run((ctx) => ctx.db.query("unsentEmails").unique());
  expect(email).toMatchObject({ to: shop, subject: "Pollination service for Marie Tremblay" });
  expect(email?.text).toContain("Surface Area: 4 acres");
});

test("nothing is sent when Google refuses the visitor", async () => {
  google(false);
  const t = start();
  await expect(t.action(api.contact.send, { form, recaptchaToken: "bad" })).rejects.toThrow(/CAPTCHA_FAILED/);
  expect(await t.query(internal.emails.lastUnsent, { to: shop })).toBeNull();
});

test.each([{ email: "marie" }, { produce: " " }, { address: "x".repeat(256) }])(
  "%j is refused before asking Google",
  async (change) => {
    const fetch = google(true);
    const send = start().action(api.contact.send, { form: { ...form, ...change }, recaptchaToken: "token" });
    await expect(send).rejects.toThrow(/INVALID_FORM/);
    expect(fetch).not.toHaveBeenCalled();
  },
);

test("without the reCAPTCHA secret the form refuses instead of skipping the check", async () => {
  vi.stubEnv("RECAPTCHA_SECRET_KEY", "");
  const fetch = google(true);
  await expect(start().action(api.contact.send, { form, recaptchaToken: "token" })).rejects.toThrow(
    /RECAPTCHA_SECRET_KEY/,
  );
  expect(fetch).not.toHaveBeenCalled();
});
