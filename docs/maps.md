# Street maps

By default whereleak draws points over a plain background and loads nothing
from the network. A street map appears only when the site has its own map
file, and only after the person agrees, because every map picture (tile) a
browser downloads tells the map server which area someone is looking at,
and on this site that's often their home.

So the map file is always **ours**: a [PMTiles](https://docs.protomaps.com/pmtiles/)
file cut from the free [Protomaps](https://protomaps.com/) build of
OpenStreetMap data. It's never a third-party tile service such as Google's or
OpenStreetMap's own servers.

## How the app finds the file

Set `VITE_TILES_URL` at build time to either:

- **a path on the site itself,** such as `/tiles/india.pmtiles` (the live
  site, served from R2 by the Worker) or `/tiles/hyderabad.pmtiles` (a local
  preview, from `apps/web/public/tiles/`). The page's Content-Security-Policy
  then allows `connect-src 'self'` and nothing else; or
- **a full https address** on another host. The policy then allows that one
  origin and nothing else.

Anything else (a relative path without `/`, `//host`, other schemes, or an
address with a user name or password) stops the build with an error.

Without `VITE_TILES_URL`, the "Show a street map" button isn't shown.

Place names aren't drawn yet: labels need font files hosted as well. Roads,
water, parks and land use are.

## Get the tool

Download `pmtiles` for your computer from the
[go-pmtiles releases](https://github.com/protomaps/go-pmtiles/releases)
and check the file against the release's SHA-256 digest. It's a single
program; nothing else to install.

Builds are listed at <https://build-metadata.protomaps.dev/builds.json>.
Use the newest `key`, for example `20261230.pmtiles`. Extracting downloads
only the parts of the build you ask for, not the whole planet.

## Local preview: Hyderabad (about 49 MB)

The invented person on the first screen "lives" in Hyderabad. This file has
low-detail India (zoom 0 to 8, about 19 MB), so zoomed-out maps aren't grey,
plus full-detail Hyderabad (zoom 9 to 15, about 31 MB):

```
B=https://build.protomaps.com/20261230.pmtiles
pmtiles extract $B india-z0-8.pmtiles --bbox=68.1,6.5,97.4,35.7 --maxzoom=8
pmtiles extract $B hyd-z9-15.pmtiles --bbox=78.20,17.20,78.75,17.65 --minzoom=9
pmtiles merge india-z0-8.pmtiles hyd-z9-15.pmtiles apps/web/public/tiles/hyderabad.pmtiles
pmtiles verify apps/web/public/tiles/hyderabad.pmtiles

VITE_TILES_URL=/tiles/hyderabad.pmtiles pnpm --filter @whereleak/web build
pnpm --filter @whereleak/web preview
```

`apps/web/public/tiles/` is in `.gitignore`: tile files never go into the
repo. Outside Hyderabad, zooming in past level 8 shows plain background.

## The real site: all of India on Cloudflare R2

Sizes measured on 30 December 2026 for the box 68.1° to 97.4° E, 6.5° to
35.7° N, which includes parts of neighbouring countries:

| Up to zoom | Size | |
|---|---|---|
| 8 | 19 MB | Country and state level only |
| 10 | 127 MB | Cities, main roads |
| 12 | 672 MB | Most streets |
| **14** | **2.5 GB** | **Recommended.** All streets; closer views are enlarged from zoom 14 |
| 15 | 5.3 GB | Adds detail such as building outlines |

The file is too large for the site's own hosting (Cloudflare limits each
static file to 25 MiB), so it goes in a **private** R2 bucket. A small Worker
on the site (`apps/web/src/worker/`) reads it by byte range and serves it at
`/tiles/<name>.pmtiles`. The map then comes from the site's own address, so:

- the bucket needs no public address, no custom domain and no CORS rule;
- the page's policy stays `connect-src 'self'`;
- the Worker answers only `GET` and `HEAD` on `/tiles/*`, accepts no uploads,
  and logs nothing.

R2's free tier covers 10 GB of storage and 10 million reads a month, and R2
doesn't charge for downloads. Each piece of map a browser loads is one Worker
request (100,000 a day on the free plan) and one R2 read; a street-map visit
takes roughly 100 to 300. Points-only visits cost nothing.

### Build the file

```
pmtiles extract $B .tiles/india.pmtiles --bbox=68.1,6.5,97.4,35.7 --maxzoom=14
pmtiles verify .tiles/india.pmtiles
```

`.tiles/` is git-ignored. Don't put a file this big in `apps/web/public/`:
every build would copy it into `dist/`.

### Set up R2 (once)

1. In the Cloudflare dashboard, enable R2 and create a bucket named
   `whereleak-tiles` (the name in `wrangler.jsonc`). Leave public access off.
   **Do this before the Worker is deployed:** a deploy fails if the bucket
   doesn't exist.
2. Under R2 > API tokens, create a token with **Object Read & Write** on that
   bucket only. Keep the Access Key ID and Secret Access Key to yourself.

### Upload

Wrangler uploads at most 315 MB per file, so use `rclone` (`brew install
rclone`). This passes the keys through the environment for one command and
stores nothing; the key prompts don't echo what you paste:

```
read -r "R2_ID?Access Key ID: "; read -rs "R2_SECRET?Secret Access Key: "; echo
RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET" \
RCLONE_CONFIG_R2_ENDPOINT="https://<account id>.r2.cloudflarestorage.com" \
rclone copyto .tiles/india.pmtiles r2:whereleak-tiles/india.pmtiles \
  --s3-upload-cutoff 100M --s3-chunk-size 100M --progress
unset R2_ID R2_SECRET
```

(The `read` lines are for zsh, the macOS default shell.)

### Switch it on

Set the repository variable `VITE_TILES_URL` to `/tiles/india.pmtiles` and
redeploy. After each deploy, CI checks the map file: a range request must
return 206 with a real PMTiles file, the site's protections, and no CORS
opening, and an upload attempt must be refused.

**Privacy:** the Worker keeps no logs and Cloudflare's observability is off
for it. The bucket never sees anyone's file, but a request log would show
which map areas were viewed, so don't turn logging on.

## The test map

The browser tests use `apps/web/e2e/fixtures/hyderabad-z9-11.pmtiles`
(167 KB, zoom 9 to 11, central Hyderabad), so street maps load without
errors on any machine, CI included. Remake it with:

```
pmtiles extract $B apps/web/e2e/fixtures/hyderabad-z9-11.pmtiles --bbox=78.40,17.33,78.52,17.42 --minzoom=9 --maxzoom=11
```

## Credit

The map, and the test map above, carry "Map data © OpenStreetMap contributors", as the
[OpenStreetMap licence](https://www.openstreetmap.org/copyright) requires,
and the README credits it too.
