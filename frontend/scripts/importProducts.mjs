// Copies the product list of a Django site into the Convex deployment named in .env.local.
// It only reads Django's public product list. Run it again at any time: nothing is added twice.
//   node scripts/importProducts.mjs http://localhost:8000/api
import { spawnSync } from "node:child_process";

const djangoApi = process.argv[2];
if (!djangoApi) throw new Error("Give the Django API address, for example http://localhost:8000/api");

const toCents = (price) => {
  const [, units, cents] = /^(\d+)\.(\d{2})$/.exec(price) ?? [];
  if (units === undefined) throw new Error(`Not a price: ${price}`);
  return Number(units) * 100 + Number(cents);
};

const response = await fetch(`${djangoApi}/base/product/`);
if (!response.ok) throw new Error(`Django answered ${response.status}`);
const products = (await response.json()).map((p) => ({
  legacyId: p.id,
  name: p.name ?? "",
  frenchName: p.french_name ?? "",
  imageUrl: p.image ?? "",
  category: p.category ?? "other",
  description: p.description ?? "",
  frenchDescription: p.french_description ?? "",
  rating: Number(p.rating ?? 0),
  numReviews: p.num_reviews ?? 0,
  priceCents: toCents(p.price),
  countInStock: p.count_in_stock ?? 0,
  collectsTax: p.collects_tax,
}));

// Small batches: Windows limits the length of a command.
for (let i = 0; i < products.length; i += 5) {
  const batch = JSON.stringify({ products: products.slice(i, i + 5) });
  const args = ["node_modules/convex/bin/main.js", "run", "migration:importProducts", batch];
  const run = spawnSync(process.execPath, args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  console.log(`${Math.min(i + 5, products.length)} of ${products.length}`, run.stdout.replace(/\s+/g, " "));
}
