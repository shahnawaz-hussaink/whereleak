/**
 * Issue an API key by hand (for a one-time check paid outside Razorpay, or a
 * lost key). Prints the key once; only its hash is stored.
 *   pnpm --filter @whereleak/api key:create -- --email ops@example.com --plan check [--days 30]
 */
import { parseArgs } from "node:util";
import { loadConfig } from "../src/config";
import { Store } from "../src/db";
import { hashKey, keyHint, newId, newKey } from "../src/keys";
import { PLANS, isPlanId } from "../src/plans";

// pnpm passes the "--" in `key:create -- --email …` on to the script; drop it.
const args = process.argv.slice(2).filter((a) => a !== "--");
const { values } = parseArgs({ args, options: { email: { type: "string" }, plan: { type: "string" }, days: { type: "string" } } });
const email = (values.email ?? "").trim().toLowerCase();
if (!email.includes("@") || !isPlanId(values.plan)) {
  process.stderr.write("Usage: key:create --email <address> --plan check|business [--days N]\n");
  process.exit(2);
}
const days = values.days ? Number(values.days) : PLANS[values.plan].days;
const store = new Store(loadConfig().databasePath);
const now = Date.now();
const account = store.grant(newId("acct"), email, values.plan, days, now);
const key = newKey();
store.addKey(hashKey(key), account.id, keyHint(key), now);
process.stdout.write(`Account ${account.id} (${account.plan}) until ${new Date(account.paidUntil).toISOString().slice(0, 10)}\nAPI key (shown once): ${key}\n`);
store.close();
