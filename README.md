# whereleak

**See what your location data gives away, then fix it.**

Drop in a location history file and see what a stranger could work out
from it: likely home, workplace, routine, nights away. Then make a safer
copy and see, honestly, what can still be found.

Everything runs on your own device. Files are never uploaded.

> Status: early development. The engine and CLI work; the web app comes next.

## Try it

```
pnpm install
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

## Honest limits

These are measured numbers. Rerun them with `pnpm accuracy`, `pnpm privacy` and `pnpm bench`.

- **Accuracy on invented people:**
  - 240 people across 8 kinds of routine.
  - Home and work found within 150 m for 100% of them. Median error 1 m, worst 38 m.
  - Night-shift routines are always flagged as low confidence.
  - **Invented data is tidier than real life, even with the noise we add.** Real-world accuracy is unknown until people test their own files.
- **What still leaks after cleaning** (30 invented office workers, default settings):
  - About 3% still have their home found within 150 m by at least one attack.
  - About a third are still narrowed to within 500 m.
  - The removed area itself shows there is something there.
- **Usefulness lost:** hiding home and work removes most points (about 60%), because that's where people spend most of their time.
- **Speed (Node, Apple M3):** 113 MB parses in 1.5 s and is analysed in 0.9 s. Memory stays near 80 MB, even at 338 MB. Browser timing is still to come.
- **Time zones:** `Records.json`, Semantic History and GPX don't record local time. The tool assumes your computer's zone and says so.
- **Not legal advice:** nothing here claims compliance with any law, including India's DPDP Act. Anyone using this for compliance should have a lawyer review their process.

## Use it only for your own data

Check only data that is yours, or data you have the right to check. This
is not a tool for looking up or tracking another person.

## Development

```
pnpm test        # unit tests (engine, sample generator, CLI)
pnpm accuracy    # home/work accuracy on 240 invented people
pnpm privacy     # what each attack still finds after cleaning
pnpm sample      # regenerate sample files; --big 100 for a 100 MB file
pnpm bench <file>
```

The project is a pnpm workspace in TypeScript (strict):

- **`packages/engine`:** pure functions, with no browser or Node APIs.
- **`packages/sample`:** the invented-person generator. It shares no code with the engine.
- **`packages/cli`:** the command-line tool.

See [docs/PLAN.md](docs/PLAN.md) and [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Licence

[AGPL-3.0](LICENSE). Map data, when the web app uses it, © OpenStreetMap contributors.
