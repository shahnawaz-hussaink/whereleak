# Deploying the website

The website is static files (the checker and the company pages) on
[Cloudflare Workers static assets](https://developers.cloudflare.com/workers/static-assets/),
free, plus one small script that serves the street-map file from a private
R2 bucket (`apps/web/src/worker/`). That script answers only `GET` and `HEAD`
on `/tiles/*` and accepts no uploads. People's files are read in their own
browser and are never sent anywhere, including here.

The R2 bucket `whereleak-tiles` must exist before a deploy, even an empty
one, or Wrangler stops with an error. Creating it is step 1 of
[Set up R2](maps.md#set-up-r2-once).

GitHub does the deploying. After every push to `main`, once all of CI has
passed, the `deploy` job builds the site, uploads it with Wrangler, then
checks the live security headers. Until the Cloudflare secrets exist, the job
skips with a note instead of failing.

The business API isn't deployed by this. It needs a real server and only
matters once a company wants hosted checks.

## One-time setup (about 15 minutes)

### 1. Cloudflare

1. Create a free account at <https://dash.cloudflare.com/sign-up>.
2. Open **Workers & Pages** once and pick your `workers.dev` subdomain. The
   site will live at `https://whereleak.<subdomain>.workers.dev`.
3. Copy your **Account ID**. It's on the account home page and in the
   Workers & Pages sidebar.
4. Create an API token: **My Profile → API Tokens → Create Token → "Edit
   Cloudflare Workers"** template. Under **Account Resources**, choose only
   your account. Under **Zone Resources**, choose a specific zone if you
   have one, or leave it as is. Copy the token; it's shown once.

### 2. GitHub

In the repository, open **Settings → Secrets and variables → Actions**.

**Secrets** (hidden, never printed in logs):

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 1.4 |
| `CLOUDFLARE_ACCOUNT_ID` | the Account ID from step 1.3 |

**Variables** (built into the public site, so not secret):

| Name | Value | Needed? |
|---|---|---|
| `VITE_CONTACT_EMAIL` | the address "Book a check" drafts go to | Yes, or the Book form stays disabled. Use a role address, not a personal one. |
| `VITE_TILES_URL` | `/tiles/india.pmtiles` | Only for street maps, once the file is in the R2 bucket; see [maps.md](maps.md). Any other path on the site stops the deploy |
| `SITE_URL` | `https://your-domain` | Only once the site has its own domain |

### 3. Deploy

Go to **Actions → CI**, open the latest run on `main`, and choose **Re-run
all jobs**. Or push any change to `main`. When the `deploy` job finishes,
its log shows the address and "Header check passed".

## What the headers do

The build writes `apps/web/dist/_headers` from the same policy each page
already carries in a `<meta>` tag, so the two can't drift apart:

| Header | Why |
|---|---|
| `Content-Security-Policy` | No outside connections, scripts only from this site, plus `frame-ancestors 'none'` so no other site can embed it (a `<meta>` tag can't do that part) |
| `Strict-Transport-Security` | Browsers keep using https |
| `Permissions-Policy` | Location, camera, microphone and similar features are off for the page |
| `Referrer-Policy: no-referrer` | Links out don't tell other sites where the person came from |
| `X-Content-Type-Options`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` | Older or extra protection against misuse of files and windows |
| No long `Cache-Control` | Cloudflare's default: browsers check each file with a small "not modified" request. A year's cache would also apply to a 404, so a file missing during a deploy or after a rollback could stay broken for a year |

`apps/web/scripts/check-headers.mjs` checks all of this against the live
site after each deploy, and works against any copy:
`node apps/web/scripts/check-headers.mjs https://...`

## Privacy on Cloudflare

- **What Cloudflare sees:** like any host, the visitor's IP address, which
  pages and files they load, and their browser. Never file contents,
  coordinates or file names: the page can't send those anywhere.
- **Logs:** `observability` is off in `wrangler.jsonc`, so the Worker keeps
  no request logs or traces, and its code writes nothing to the console. That
  matters for the map: a log of `/tiles/` requests would show which areas
  people looked at.
- **Analytics:** keep Cloudflare Web Analytics off. It's off unless someone
  turns it on; with a custom domain, check **Web Analytics** for that domain
  and don't enable automatic setup. The brief rules out analytics that could
  see locations or file names, and third-party trackers.
- **If you publish a privacy notice,** have a lawyer review it. Nothing here
  claims compliance with any law.

## A custom domain later

Workers custom domains need the domain's DNS on Cloudflare. Then add to
`wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "whereleak.example", "custom_domain": true }]
```

and set the `SITE_URL` variable to `https://whereleak.example`.

## Undo a bad deploy

In the Cloudflare dashboard, open the Worker's **Deployments** and roll back
to the previous version, or run `npx wrangler rollback` with the same token.
Then fix `main`; the next push deploys again.

## Run it locally like Cloudflare does

```
pnpm --filter @whereleak/web build
npx wrangler@4 dev                  # serves apps/web/dist on this computer, with the real _headers
node apps/web/scripts/check-headers.mjs http://localhost:8787
```
