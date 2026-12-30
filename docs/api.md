# Business API

The hosted leak test, for companies that would rather send a dataset than
run the command-line tool. The same test is free in the CLI
(`whereleak leaktest`) and the GitHub Action, which run on your own
machines.

> Status: built and tested, not hosted yet. Payments are Razorpay **test
> mode only**: the server refuses any key that doesn't start with
> `rzp_test_`. Going live needs the owner's approval and a code change.

## Privacy

- Uploads are streamed straight into the parser, in memory. They're never
  written to disk and are gone when the request ends.
- Only the totals are stored (counts, shares, per-attack numbers). Never a
  coordinate, a user id from the upload, or a file name. Per-user rows come
  back in the response only when you ask (`?rows=1`), and aren't kept.
- Logs record method, route, status and time only.
- API keys are stored as SHA-256 hashes and shown once.
- `apps/api/test/privacy.test.ts` checks all of this: it uploads files with
  known coordinates, user ids and names, then searches the logs, every
  stored row and new temp files for them.

## Use

```
curl -H "Authorization: Bearer wl_…" \
  -F file=@trips.masked.csv -F original=@trips.csv \
  "https://API_HOST/v1/leak-tests?tz=Asia/Kolkata"
```

| Endpoint | What it does |
|---|---|
| `POST /v1/leak-tests` | Multipart: `file` (required), `original` (optional). Query: `tz`, `rows=1`. Returns the result (201). |
| `GET /v1/leak-tests/:id` | A stored result (totals only). |
| `GET /v1/leak-tests/:id/report` | The audit report, as an HTML page. |
| `GET /v1/account` | Plan, paid-until date, and leak tests used this month. |
| `POST /v1/billing/links` | `{ "plan": "check" or "business", "email": "…" }`. Returns a Razorpay Payment Link URL. |
| `GET /billing/return` | Where Razorpay sends the buyer back. Shows the API key once. |
| `POST /v1/billing/webhook` | Razorpay's `payment_link.paid` webhook. |

Errors: `401` no or bad key, `402` paid access ended, `429` monthly quota
used, `413` upload too large, `415` not multipart, `422` not location data.

## Plans (test mode)

| Plan | Price | Access | Leak tests |
|---|---|---|---|
| `check` | ₹15,000 | 30 days | 20 a month |
| `business` | ₹5,000 | 31 days per payment (no automatic renewal yet) | 200 a month |

A payment adds access once, however many times Razorpay retries the
webhook. A second payment from the same email extends the account and
keeps its key.

## How a payment is confirmed

1. The return page checks Razorpay's signature: HMAC-SHA256 of
   `link_id|reference_id|status|payment_id`, keyed by the key secret, as in
   Razorpay's own SDK.
2. It then asks Razorpay that the link is paid, in full, with the right
   reference. It doesn't trust the redirect alone.
3. The webhook (signed over the raw body with the webhook secret) does the
   same independently, so access is granted even if the buyer closes the
   tab. The key is shown only on the return page; a buyer who misses it
   gets one from `key:create` after we check by email.

## Run it

```
pnpm --filter @whereleak/api dev            # http://127.0.0.1:8787
pnpm --filter @whereleak/api key:create -- --email ops@example.com --plan check
```

Settings (environment variables): `PORT` (8787), `HOST` (127.0.0.1),
`DATABASE_PATH` (whereleak-api.db), `PUBLIC_URL` (where Razorpay sends
buyers back), `MAX_UPLOAD_MB` (200), and `RAZORPAY_KEY_ID`,
`RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (test keys, all three or
none). Without Razorpay settings, payments are off and keys can still be
issued by hand.

## Not done yet

- Hosting, HTTPS and backups for the database.
- Automatic monthly renewal (Razorpay Subscriptions).
- Revoking or rotating keys from the API.
- Tested against Razorpay's real test servers: so far only against a fake
  that follows their documented formats. Needs test keys.
