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

- **a path on the site itself,** such as `/tiles/hyderabad.pmtiles`. The
  page's Content-Security-Policy then allows `connect-src 'self'` and
  nothing else; or
- **a full https address,** such as a file on Cloudflare R2. The policy then
  allows that one origin and nothing else.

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
static file to 25 MiB), so it goes in an R2 bucket. R2's free tier covers
10 GB of storage, and R2 doesn't charge for downloads.

```
pmtiles extract $B india-z14.pmtiles --bbox=68.1,6.5,97.4,35.7 --maxzoom=14
pmtiles verify india-z14.pmtiles
```

Then, in the Cloudflare dashboard:

1. Create an R2 bucket and upload `india-z14.pmtiles`. Wrangler can do it
   too: `wrangler r2 object put <bucket>/india-z14.pmtiles --file india-z14.pmtiles --remote`.
2. Make the bucket readable at its own hostname. A custom domain on the
   bucket is better than the `r2.dev` address, which Cloudflare rate-limits
   and describes as being for testing.
3. Add a CORS rule on the bucket allowing `GET` and `HEAD` from the site's
   address, with the `Range` request header allowed. The map reads the file
   in small ranges.
4. Set `VITE_TILES_URL` to the file's full https address and redeploy.

**Privacy:** turn off any logging or analytics on the bucket's hostname you
don't need. The bucket can't see anyone's file, but its request log would
show which map areas were viewed.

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
