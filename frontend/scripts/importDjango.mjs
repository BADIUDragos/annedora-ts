// Copies a Django export into Convex, then reads everything back and compares it record by record.
//   cd backend && python manage.py export_for_convex ../django.json
//   cd frontend && node scripts/importDjango.mjs ../django.json
// It talks to the deployment the Convex CLI would: .env.local, or CONVEX_SELF_HOSTED_URL and
// CONVEX_SELF_HOSTED_ADMIN_KEY. Run it again at any time: nothing is added twice. The export holds
// customer data, so delete it afterwards. Exits with 1 if anything differs.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const file = process.argv[2];
if (!file) throw new Error("Give the export file, for example ../django.json");
const data = JSON.parse(readFileSync(file, "utf8"));
const started = Date.now();
const elapsed = () => `${Math.round((Date.now() - started) / 1000)} s`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = (name, args) => {
  // Windows limits the length of a command, hence the small batches.
  const result = spawnSync(process.execPath, ["node_modules/convex/bin/main.js", "run", name, JSON.stringify(args)], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return JSON.parse(result.stdout);
};

const inBatches = (label, name, key, rows, size) => {
  let added = 0;
  for (let i = 0; i < rows.length; i += size) {
    added += run(name, { [key]: rows.slice(i, i + size) }).added;
  }
  console.log(`${label}: ${rows.length} (${added} new) after ${elapsed()}`);
};

inBatches("Products", "migration:importProducts", "products", data.products, 5);

// Convex Auth lets one computer start 20 sign-ups an hour, and each account counts as one.
let newUsers = 0;
for (const [index, user] of data.users.entries()) {
  for (;;) {
    try {
      if (run("migration:importUser", user).added) newUsers++;
      break;
    } catch (error) {
      if (!String(error.message).includes("RATE_LIMITED")) throw error;
      console.log(`Accounts: ${index} of ${data.users.length}, waiting for the hourly limit (${elapsed()})`);
      await sleep(5 * 60 * 1000);
    }
  }
}
console.log(`Accounts: ${data.users.length} (${newUsers} new) after ${elapsed()}`);

inBatches("Reviews", "migration:importReviews", "reviews", data.reviews, 10);
inBatches("Orders", "migration:importOrders", "orders", data.orders, 5);

// Compare. Addresses are compared without regard to case, as Convex Auth matches them.
const sorted = (value) =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]))
      : value;
const same = (table, a, b) =>
  table === "users"
    ? isDeepStrictEqual(sorted({ ...a, email: a.email?.toLowerCase() }), sorted({ ...b, email: b.email?.toLowerCase() }))
    : isDeepStrictEqual(sorted(a), sorted(b));

let differences = 0;
for (const table of ["users", "products", "reviews", "orders"]) {
  const there = new Map(run("migration:imported", { table }).map((row) => [row.legacyId, row]));
  const missing = data[table].filter((row) => !there.has(row.legacyId));
  const changed = data[table].filter((row) => there.has(row.legacyId) && !same(table, row, there.get(row.legacyId)));
  const extra = [...there.keys()].filter((id) => !data[table].some((row) => row.legacyId === id));
  console.log(`${table}: ${data[table].length} in Django, ${there.size} in Convex, ${missing.length} missing, ${changed.length} different, ${extra.length} only in Convex`);
  for (const row of changed.slice(0, 5)) {
    console.log(`  ${table} ${row.legacyId}\n    Django: ${JSON.stringify(sorted(row))}\n    Convex: ${JSON.stringify(sorted(there.get(row.legacyId)))}`);
  }
  differences += missing.length + changed.length + extra.length;
}

const totals = (orders) => orders.reduce((sum, order) => sum + order.totalCents, 0);
const convexOrders = run("migration:imported", { table: "orders" });
console.log(`Order totals: Django ${totals(data.orders)} cents, Convex ${totals(convexOrders)} cents`);
if (totals(data.orders) !== totals(convexOrders)) differences++;

console.log(differences === 0 ? `Everything matches (${elapsed()}).` : `${differences} differences (${elapsed()}).`);
process.exit(differences === 0 ? 0 : 1);
