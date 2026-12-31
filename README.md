# whereleak

**See what your location data gives away, then fix it.**

Drop in a location history file and see what a stranger could work out
from it: likely home, workplace, routine, nights away. Then make a safer
copy and see, honestly, what can still be found.

Everything runs on your own device. Files are never uploaded.

> Status: early development. The engine, CLI, web app, GitHub Action and business API work; nothing is hosted yet.

![The web app on an invented person: the report's hidden findings, the likely home revealed, then the replay that narrows the file from a whole city to one spot](docs/demo.gif)

*Recorded from sample data: an invented person whose places are public landmarks, not a real file. Re-create it with `GIF=1 pnpm --filter @whereleak/web exec playwright test gif --project desktop`.*

## Try it

In the browser:

```
pnpm install
pnpm dev
```

Then open the address it prints. The first screen shows an invented person;
choose your own file below it. Or from the command line:

```
pnpm build
node packages/cli/dist/cli.js check packages/sample/fixtures/sample-android-timeline-export.json
```

The sample files describe **invented people who "live" at public landmarks**.
They are not real data.

Once published, this will be `npx whereleak check <file>` and `npx whereleak clean <file>`.

## What it reads

| Source | File |
|---|---|
| Google Maps Timeline, iPhone | the exported `.json` (a list of `visit` / `activity` / `timelinePath`, with `geo:lat,lng`) |
| Google Maps Timeline, Android | the exported `.json` (`semanticSegments`, `rawSignals`, `userLocationProfile`) |
| Google Takeout (older) | `Records.json`, Semantic Location History monthly files |
| Any GPS app | `.gpx` |
| Companies | `.csv` with `user_id,timestamp,lat,lng` |

The format is detected automatically, and files are streamed, so 300 MB is
fine. Broken records are skipped and counted. Each record keeps its own
local time zone.

## What it finds

Each finding comes with evidence, a confidence level and caveats, and every
one is phrased as a guess:

- **Likely home:** where night-time (10 pm to 6 am) is spent, on at least 3 nights.
- **Likely work or study:** weekdays from 10 am to 6 pm, on at least 2 days, not at home. Or "probably works from home".
- **Routine:** usual departure times, trips between home and work, the busiest day, nights away, the furthest point.
- **Predictability:** how often "the usual place for this hour of the week" is right, tested on held-out days.
- **What the file says outright:** for example, Google's own "Home" and "Work" labels.

## The safer copy

- **Holes:** everything inside a circle around each sensitive place is removed. The circle's centre is moved at random, and its size grows at random, so the hole doesn't mark the spot.
- **Options:** remove overnight stays, strip place IDs and labels (on by default), blur times, reduce precision, thin out points.
- **Android extras:** raw signals, including Wi-Fi scans, and the location profile are removed by default.
- **Attack test:** the copy is then attacked six ways, and the results are reported plainly.

**The output is safer, never "anonymous".**

## For companies: the leak test

How often can a stranger find where your users live, in your masked
location data? The leak test answers that across many users at once, and
shows counts and shares only, never coordinates.

```
whereleak leaktest trips.masked.csv --original trips.csv --fail-above 5
```

- **With `--original`:** each user's home and workplace are found in the
  original, then six attacks try to find them again in the masked file. On
  the invented 20-user sample, after whereleak's own default cleaning,
  typically 2 of 20 homes (10%) were still found within 150 m, and about
  10 more were narrowed to within 500 m. That's the median of 50 runs. The
  cleaning moves each hole at random, so runs differ: from 0 to 8 homes
  found (0% to 40%), 5 or fewer in 9 runs out of 10.
- **Without it:** a place counts as exposed when it can be found with
  medium or high confidence (16 of 20 homes in the raw sample).
- `--fail-above` exits with code 3 when too many homes are exposed.

Three ways to run it:

- **The command-line tool:** free, on your own machines.
- **The GitHub Action:** free, on your CI runner. See [docs/github-action.md](docs/github-action.md).
- **The hosted API:** paid, with Razorpay in test mode only for now. See [docs/api.md](docs/api.md).

## The web app

![The whereleak report on an invented person: likely home and workplace found, shown on a points-only map](docs/screenshot.png)

*Screenshot made from sample data: an invented person whose places are public landmarks. Re-create it with `SCREENSHOT=1 pnpm --filter @whereleak/web exec playwright test screenshot --project desktop`.*

- **Stranger's report:** each finding starts under a black bar. Reveal them
  one at a time, with the reasons and the caveats for each guess.
- **From a whole city to one spot:** an animated replay of how a stranger
  narrows the file down: every point, then only the night-time points, then
  the busiest 300 m circle, then one spot. The map glides closer at each step
  (it jumps instead if the device asks for reduced motion).
- **How few points:** a slider hands a stranger only 3 to 500 random points
  from your file and shows how often a crude guess still lands on your home.
  On an invented office worker, 10 random points were enough most of the time.
- **Safer copy:** choose what to remove, download the same kind of file, and
  see each of the six attacks replayed against it.

**Pages for companies:** `/business/`, `/pricing/` and `/book/`. The
"Book a check" form doesn't send anything: it writes an email draft for the
person to send from their own email app, to the address set at build time in
`VITE_CONTACT_EMAIL`. Without that setting the form is shown but disabled,
with a note that bookings aren't open. Prices and the reasoning behind them
are in [docs/market.md](docs/market.md); ideas for later are in
[ROADMAP.md](ROADMAP.md).

**Privacy in the browser:**

- The file is read by a Web Worker in the page and never uploaded. A browser
  test records every request while a file is checked, cleaned and downloaded,
  and fails if any carries the file's name, coordinates or contents. It also
  checks that the app keeps working with the network switched off.
- The page's Content-Security-Policy allows no outside connections at all.
- No analytics, no trackers and no web fonts.
- Maps are points-only by default, drawn over a bundled coastline. A street
  map is offered only when the site has its own tile file configured
  (`VITE_TILES_URL`, a PMTiles file on the site itself or its own storage),
  and it loads only after the person agrees. See [docs/maps.md](docs/maps.md)
  for making one: about 49 MB for a Hyderabad preview, 2.5 GB for all of India.

## How it fits together

One engine, three places to run it. Personal files only ever meet the copy
that runs in the person's own browser.

```mermaid
flowchart TB
  subgraph device["1 · A person's own device: free"]
    direction LR
    file["Location file"] --> worker["Engine in a<br/>Web Worker"] --> report["Report and<br/>safer copy"]
  end
  subgraph company["2 · A company's own machines or CI: free"]
    direction LR
    csv["Masked trips CSV"] --> cli["Engine in the CLI<br/>or GitHub Action"] --> totals["Share of homes and<br/>workplaces found"]
  end
  subgraph hosted["3 · Hosted API: paid"]
    direction LR
    upload["Upload, held<br/>in memory"] --> api["Engine"] --> db[("Totals only<br/>in SQLite")]
    razorpay["Razorpay<br/>test mode"] -- "signed webhook" --> access["Paid access,<br/>checked on the server"] --> api
  end
  device ~~~ company ~~~ hosted
```

- **In the browser,** the page's Content-Security-Policy blocks every outside
  connection, and a browser test fails if any request carries the file's
  name, coordinates or contents. The only optional network use is a street
  map from the site's own tile file, loaded after the person agrees.
- **The CLI and the GitHub Action** run on the company's own machines, so
  their data never comes to us. Both are free.
- **The hosted API** keeps uploads in memory, stores only totals, and never
  logs coordinates or file names; a test plants a file name and fails if it
  reaches the logs. Paid access is checked on the server.

## Honest limits

These are measured numbers. Rerun them with `pnpm accuracy`, `pnpm privacy` and `pnpm bench`.

- **Accuracy on invented people:**
  - 240 people across 8 kinds of routine.
  - Home and work found within 150 m for 100% of them. Median error 1 m, worst 38 m.
  - Night-shift routines are always flagged as low confidence.
  - **Invented data is tidier than real life, even with the noise we add.** Real-world accuracy is unknown until people test their own files.
- **What still leaks after cleaning** (30 invented office workers, default settings):
  - About 3% still have their home found within 150 m by at least one attack.
  - About 43% are still narrowed to within 500 m (a few streets).
  - The removed area itself shows there is something there.
- **Usefulness lost:** hiding home and work removes most points (about 60%), because that's where people spend most of their time.
- **Speed (Apple M3):** in the browser, a 113 MB file is analysed in 2.3 s and cleaned and attacked in 7.4 s, without the page ever freezing. In Node it parses in 1.5 s with memory near 80 MB, even at 338 MB. Phones will be slower; not measured yet.
- **Time zones:** `Records.json`, Semantic History and GPX don't record local time. The tool assumes your computer's zone and says so.
- **Not legal advice:** nothing here claims compliance with any law, including India's DPDP Act. Anyone using this for compliance should have a lawyer review their process.

## Use it only for your own data

Check only data that is yours, or data you have the right to check. This
is not a tool for looking up or tracking another person.

## Development

```
pnpm dev         # the web app, on this computer
pnpm test        # unit tests (engine, sample generator, CLI and Action, web helpers, API)
pnpm e2e         # browser tests, including the no-upload privacy test
pnpm lighthouse  # performance and accessibility scores (needs Chrome)
pnpm accuracy    # home/work accuracy on 240 invented people
pnpm privacy     # what each attack still finds after cleaning
pnpm sample      # regenerate sample files; --big 100 for a 100 MB file
pnpm bench <file>
```

The project is a pnpm workspace in TypeScript (strict):

- **`packages/engine`:** pure functions, with no browser or Node APIs.
- **`packages/sample`:** the invented-person generator. It shares no code with the engine.
- **`packages/cli`:** the command-line tool.
- **`apps/api`:** the business API (Fastify, SQLite built into Node). Totals only, never coordinates.
- **`action.yml`, `action/`:** the GitHub Action, built from `packages/cli`.
- **`apps/web`:** React and Vite. The engine runs in a Web Worker; MapLibre loads only for an opted-in street map.

The website deploys to Cloudflare Workers from CI once the secrets are set; see [docs/deploy.md](docs/deploy.md).

See [docs/PLAN.md](docs/PLAN.md) and [docs/BENCHMARKS.md](docs/BENCHMARKS.md). The pitch, demo script, launch post and outreach emails are in [docs/launch/](docs/launch/).

## Licence

[AGPL-3.0](LICENSE). Map data, when the web app uses it, © OpenStreetMap contributors.
