/**
 * Storage, in SQLite (built into Node). It holds accounts, hashed API keys,
 * payments and leak-test totals. It never holds an uploaded file, a
 * coordinate, a user id from an upload, or a file name.
 */
import { DatabaseSync } from "node:sqlite";
import { PLANS, type PlanId } from "./plans";

export interface Account {
  id: string;
  email: string;
  plan: PlanId;
  paidUntil: number;
  createdAt: number;
}

export interface Payment {
  linkId: string;
  referenceId: string;
  plan: PlanId;
  email: string;
  amountPaise: number;
  status: "created" | "paid";
  accountId: string | null;
  keyShown: boolean;
}

export interface StoredLeakTest {
  id: string;
  accountId: string;
  createdAt: number;
  summary: unknown;
}

const SCHEMA = `
create table if not exists accounts (
  id text primary key,
  email text not null unique,
  plan text not null,
  paid_until integer not null,
  created_at integer not null
);
create table if not exists api_keys (
  hash text primary key,
  account_id text not null references accounts(id),
  hint text not null,
  created_at integer not null,
  revoked_at integer
);
create table if not exists payments (
  link_id text primary key,
  reference_id text not null unique,
  plan text not null,
  email text not null,
  amount_paise integer not null,
  status text not null,
  account_id text references accounts(id),
  key_shown integer not null default 0,
  created_at integer not null,
  paid_at integer
);
create table if not exists webhook_events (
  id text primary key,
  received_at integer not null
);
create table if not exists leak_tests (
  id text primary key,
  account_id text not null references accounts(id),
  created_at integer not null,
  month text not null,
  summary_json text not null
);
create index if not exists leak_tests_month on leak_tests(account_id, month);
`;

const DAY = 86_400_000;
export const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);

type Row = Record<string, unknown>;
const account = (r: Row): Account => ({
  id: String(r.id),
  email: String(r.email),
  plan: r.plan as PlanId,
  paidUntil: Number(r.paid_until),
  createdAt: Number(r.created_at),
});
const payment = (r: Row): Payment => ({
  linkId: String(r.link_id),
  referenceId: String(r.reference_id),
  plan: r.plan as PlanId,
  email: String(r.email),
  amountPaise: Number(r.amount_paise),
  status: r.status as Payment["status"],
  accountId: r.account_id == null ? null : String(r.account_id),
  keyShown: Number(r.key_shown) === 1,
});

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("pragma journal_mode = wal; pragma foreign_keys = on;");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  // ------------------------------------------------------------ accounts and keys

  accountByKeyHash(hash: string): Account | null {
    const r = this.db
      .prepare("select a.* from api_keys k join accounts a on a.id = k.account_id where k.hash = ? and k.revoked_at is null")
      .get(hash) as Row | undefined;
    return r ? account(r) : null;
  }

  accountByEmail(email: string): Account | null {
    const r = this.db.prepare("select * from accounts where email = ?").get(email) as Row | undefined;
    return r ? account(r) : null;
  }

  accountById(id: string): Account | null {
    const r = this.db.prepare("select * from accounts where id = ?").get(id) as Row | undefined;
    return r ? account(r) : null;
  }

  /** Create the account, or add `days` of access to an existing one (from now or from its current end, whichever is later). */
  grant(id: string, email: string, plan: PlanId, days: number, now: number): Account {
    const existing = this.accountByEmail(email);
    if (existing) {
      const until = Math.max(existing.paidUntil, now) + days * DAY;
      // Business outranks a one-time check; never downgrade an active business plan.
      const keep = existing.plan === "business" && existing.paidUntil > now ? "business" : plan;
      this.db.prepare("update accounts set paid_until = ?, plan = ? where id = ?").run(until, keep, existing.id);
      return this.accountById(existing.id)!;
    }
    this.db.prepare("insert into accounts (id, email, plan, paid_until, created_at) values (?, ?, ?, ?, ?)").run(id, email, plan, now + days * DAY, now);
    return this.accountById(id)!;
  }

  addKey(hash: string, accountId: string, hint: string, now: number): void {
    this.db.prepare("insert into api_keys (hash, account_id, hint, created_at) values (?, ?, ?, ?)").run(hash, accountId, hint, now);
  }

  keyCount(accountId: string): number {
    return Number((this.db.prepare("select count(*) n from api_keys where account_id = ? and revoked_at is null").get(accountId) as Row).n);
  }

  // ------------------------------------------------------------ payments

  addPayment(p: { linkId: string; referenceId: string; plan: PlanId; email: string; now: number }): void {
    this.db
      .prepare("insert into payments (link_id, reference_id, plan, email, amount_paise, status, created_at) values (?, ?, ?, ?, ?, 'created', ?)")
      .run(p.linkId, p.referenceId, p.plan, p.email, PLANS[p.plan].amountPaise, p.now);
  }

  payment(linkId: string): Payment | null {
    const r = this.db.prepare("select * from payments where link_id = ?").get(linkId) as Row | undefined;
    return r ? payment(r) : null;
  }

  /** Mark a payment paid and link its account. Returns false if it was already paid (so access is granted only once). */
  markPaid(linkId: string, accountId: string, now: number): boolean {
    const r = this.db.prepare("update payments set status = 'paid', account_id = ?, paid_at = ? where link_id = ? and status = 'created'").run(accountId, now, linkId);
    return Number(r.changes) === 1;
  }

  /** Claim the one-time showing of a key for this payment. Returns false if it was already shown. */
  claimKeyShowing(linkId: string): boolean {
    const r = this.db.prepare("update payments set key_shown = 1 where link_id = ? and key_shown = 0 and status = 'paid'").run(linkId);
    return Number(r.changes) === 1;
  }

  /** Whether a webhook event id was handled before. */
  seenEvent(id: string): boolean {
    return this.db.prepare("select 1 from webhook_events where id = ?").get(id) !== undefined;
  }

  /** Remember a handled webhook event id (safe to call twice). */
  recordEvent(id: string, now: number): void {
    this.db.prepare("insert or ignore into webhook_events (id, received_at) values (?, ?)").run(id, now);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("begin immediate");
    try {
      const out = fn();
      this.db.exec("commit");
      return out;
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }

  // ------------------------------------------------------------ leak tests

  testsThisMonth(accountId: string, now: number): number {
    return Number((this.db.prepare("select count(*) n from leak_tests where account_id = ? and month = ?").get(accountId, monthOf(now)) as Row).n);
  }

  addLeakTest(id: string, accountId: string, summary: unknown, now: number): void {
    this.db.prepare("insert into leak_tests (id, account_id, created_at, month, summary_json) values (?, ?, ?, ?, ?)").run(id, accountId, now, monthOf(now), JSON.stringify(summary));
  }

  leakTest(id: string, accountId: string): StoredLeakTest | null {
    const r = this.db.prepare("select * from leak_tests where id = ? and account_id = ?").get(id, accountId) as Row | undefined;
    return r ? { id: String(r.id), accountId: String(r.account_id), createdAt: Number(r.created_at), summary: JSON.parse(String(r.summary_json)) } : null;
  }

  /** Every stored value as text, for privacy tests. */
  dump(): string {
    const tables = ["accounts", "api_keys", "payments", "webhook_events", "leak_tests"];
    return tables.map((t) => JSON.stringify(this.db.prepare(`select * from ${t}`).all())).join("\n");
  }
}
