import { expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { linkCode, password, register, sessionIdentity, start, type T } from "./test.setup";

const anna = { legacyId: 7, email: "Anna@example.com", name: "Anna", isStaff: false };

async function setPassword(t: T, email: string) {
  const asked = await t.mutation(api.auth.startPasswordRecovery, { email });
  if (!asked.success) throw new Error(asked.userError.error);
  return await t.mutation(api.auth.completePasswordRecovery, {
    emailCode: await linkCode(t, anna.email),
    browserSecret: asked.browserSecret,
    newPassword: password,
  });
}

test("an imported customer sets a password from the emailed link, then signs in", async () => {
  const t = start();
  const { userId } = await t.mutation(internal.migration.importUser, anna);

  const early = await t.mutation(api.auth.signInWithEmailPassword, { email: anna.email, password });
  expect(early).toMatchObject({ status: "error", userError: { error: "INVALID_CREDENTIALS" } });

  expect((await setPassword(t, "anna@example.com")).status).toBe("complete");
  const signedIn = await t.mutation(api.auth.signInWithEmailPassword, {
    email: "anna@example.com",
    password,
  });
  if (signedIn.status !== "complete") throw new Error(signedIn.userError.error);
  const me = await t.withIdentity(sessionIdentity(signedIn.tokens)).query(api.users.me, {});
  expect(me).toEqual({ id: userId, name: "Anna", email: anna.email, isStaff: false });
});

test("a reset link is never logged, because development logs reach the browser", async () => {
  const methods = ["log", "info", "warn", "error", "debug"] as const;
  const spies = methods.map((method) => vi.spyOn(console, method));
  const t = start();
  await t.mutation(internal.migration.importUser, anna);
  await t.mutation(api.auth.startPasswordRecovery, { email: anna.email });
  const code = await linkCode(t, anna.email);
  expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(code);
  vi.restoreAllMocks();
});

test("a link does not work without the browser secret of the person who asked for it", async () => {
  const t = start();
  await t.mutation(internal.migration.importUser, anna);
  await t.mutation(api.auth.startPasswordRecovery, { email: anna.email });
  const stolen = await t.mutation(api.auth.completePasswordRecovery, {
    emailCode: await linkCode(t, anna.email),
    browserSecret: "not-the-secret",
    newPassword: password,
  });
  expect(stolen.status).toBe("error");
});

test("importing a customer again keeps one account, and leaves no email behind", async () => {
  const t = start();
  const first = await t.mutation(internal.migration.importUser, anna);
  const again = await t.mutation(internal.migration.importUser, { ...anna, name: "Anna B" });
  expect(again).toEqual({ userId: first.userId, added: false });
  const rows = await t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(),
    emails: await ctx.db.query("unsentEmails").collect(),
  }));
  expect(rows.users.map((u) => u.name)).toEqual(["Anna B"]);
  expect(rows.emails).toEqual([]);
});

test("two customers cannot share an email, whatever its case", async () => {
  const t = start();
  await t.mutation(internal.migration.importUser, anna);
  await expect(
    t.mutation(internal.migration.importUser, { ...anna, legacyId: 8, email: "anna@example.com" }),
  ).rejects.toThrow(/User 8: EMAIL_TAKEN/);
  expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(1);
});

test("one hour takes 20 customers; the next one is refused and leaves nothing half done", async () => {
  const t = start();
  const add = (legacyId: number) =>
    t.mutation(internal.migration.importUser, {
      ...anna,
      legacyId,
      email: `person${legacyId}@example.com`,
    });
  for (let legacyId = 1; legacyId <= 20; legacyId++) await add(legacyId);
  await expect(add(21)).rejects.toThrow(/User 21: RATE_LIMITED/);
  expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(20);
});

test("someone who is not signed in is nobody", async () => {
  expect(await start().query(api.users.me, {})).toBeNull();
});

test("a new customer registers, opens the emailed link and is signed in", async () => {
  const t = start();
  const marie = await register(t, "marie@example.com", " Marie-Ève O'Neil ");
  expect(await marie.query(api.users.me, {})).toMatchObject({
    name: "Marie-Ève O'Neil",
    email: "marie@example.com",
    isStaff: false,
  });
});

test("registering is not enough to sign in: the emailed link has to be opened", async () => {
  const t = start();
  const email = "marie@example.com";
  await t.mutation(api.auth.signUpWithEmailPassword, { email, password });
  const early = await t.mutation(api.auth.signInWithEmailPassword, { email, password });
  expect(early).toMatchObject({ status: "error", userError: { error: "USER_NOT_FOUND" } });
});

test("registering with an imported customer's email is refused", async () => {
  const t = start();
  await t.mutation(internal.migration.importUser, anna);
  const taken = await t.mutation(api.auth.signUpWithEmailPassword, { email: "anna@example.com", password });
  expect(taken).toMatchObject({ success: false, userError: { error: "EMAIL_TAKEN" } });
});

test.each(["", "Anne2", "www.example.com", "see http://x", "<b>Anne</b>", "x".repeat(61)])(
  "%j is not a name",
  async (name) => {
    const marie = await register(start(), "marie@example.com", "Marie");
    await expect(marie.mutation(api.users.setName, { name })).rejects.toThrow(/INVALID_NAME/);
  },
);

test("only a signed-in person can set a name", async () => {
  await expect(start().mutation(api.users.setName, { name: "Marie" })).rejects.toThrow(/NOT_SIGNED_IN/);
});

test("changing a password needs the current one", async () => {
  const t = start();
  const email = "marie@example.com";
  const marie = await register(t, email, "Marie");
  const newPassword = "maple-Otter-48-lantern";
  const wrong = await marie.mutation(api.auth.changePassword, { currentPassword: newPassword, newPassword });
  expect(wrong).toMatchObject({ success: false, userError: { error: "INVALID_CREDENTIALS" } });
  const right = await marie.mutation(api.auth.changePassword, { currentPassword: password, newPassword });
  expect(right).toEqual({ success: true });
  const signIn = (pass: string) =>
    t.mutation(api.auth.signInWithEmailPassword, { email, password: pass });
  expect((await signIn(password)).status).toBe("error");
  expect((await signIn(newPassword)).status).toBe("complete");
});
