# Benchmarks

Measured numbers only. Re-run them yourself; don't quote these as guarantees.

## Engine, Node (streamed, 1 MB chunks)

Machine: Apple M3, 16 GB RAM, Node 26.13.1. Measured 2026-12-29.
File: Records.json for one invented person (office worker at a public landmark), made with `pnpm sample --big <MB>`.

| File | Records | Parse | Analyse | Peak JS heap |
|---|---|---|---|---|
| 113 MB (19 years) | 815,784 | 1.45 s | 0.94 s | 82 MB |
| 338 MB | 2,449,783 | 4.35 s | 2.89 s | 82 MB |

Memory stays flat as files grow: the parser holds one element at a time,
and fixes are stored in typed arrays.

To reproduce:

```
pnpm sample --big 100
pnpm bench packages/sample/fixtures/big-records-100mb.json
```

## In the browser

Apple M3, 16 GB, headless Chromium 161 via Playwright (`apps/web/e2e/perf.spec.ts`),
production build. File: `big-records-100mb.json` (113 MB, 815,784 records, one invented person over many years).

| Step | Time |
|---|---|
| Hand the file to the worker | 0.02 s |
| Read and analyse (including the "whole city to one spot" steps) | 2.9 s |
| Make the safer copy, re-read it and run all attacks before and after | 8.9 s |
| Longest main-thread task during all of it | none over 50 ms (0 long tasks) |
| One animation frame while reading | 17 ms |

Before the attacks were sped up (grid-indexed clustering and nearest-data
search, a 5,000-point sample of trip ends for the hole-edge search), cleaning
and attacking this file took 59 s. The speed-up did not change which attacks
find what on the 100 MB file. On the invented office workers, homes found
within 150 m stayed at 3%, but "narrowed to within 500 m" rose from about a
third to 43%, most likely because the nearest-data search no longer ignores
data beyond 3.5 km.

Measured again on 30 December 2026, after the "whole city to one spot"
replay was added: analysis went from 2.3 s to 2.9 s, which is the cost of
that step. Cleaning varies between runs (7.4 to 8.9 s so far) and that step
doesn't touch it.

A mid-range phone has not been measured yet.

## Lighthouse

`pnpm lighthouse` (mobile settings, 3 runs per page, production build), 30 December 2026, medians:

| Page | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| `/` (the checker) | 99 | 100 | 100 | 91 |
| `/business/` | 100 | 100 | 100 | 91 |
| `/pricing/` | 100 | 100 | 100 | 91 |
| `/book/` | 100 | 100 | 100 | 91 |

SEO loses points only because Lighthouse fetches `robots.txt` from inside the
page, and the page's privacy policy forbids all connections. Crawlers are not
affected.

## Accuracy and privacy

`pnpm accuracy` and `pnpm privacy` print the current numbers. Both run on
invented people, which are tidier than real files; real-world accuracy is
unknown until tested on files people choose to check themselves.
