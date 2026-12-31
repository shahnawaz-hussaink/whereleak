# whereleak: plan

Promise: "See what your location data gives away, then fix it."

## Status
- Phase 0 (setup): done. The folder, git init, .gitignore (Timeline*.json etc.) and .nvmrc (Node 26 LTS) exist.
- Phase 1 (engine, CLI): done, merged in PR #1.
- Phase 2 (web): done, merged in PR #2.
- Phase 3 (market research, company pages, booking form, Phase 2 gaps): done, merged in PR #3.
- Phase 4 (leak test, CLI, GitHub Action, API, Razorpay test mode): done, merged in PR #4.
- Phase 5 (launch kit: README GIF, architecture diagram, pitch, demo script, LinkedIn post, outreach emails): built on feat/launch, waiting for approval.

## Repo layout (pnpm workspace, TypeScript strict)
```
packages/engine   parse → normalise → analyse → clean → attack. Pure TS, zero runtime deps.
packages/sample   invented-person generator (public landmarks, seeded RNG), fixtures for every format
packages/cli      npx whereleak check|clean <file>
apps/web          React + Vite, engine in a Web Worker, MapLibre loaded on demand
apps/api          Fastify + SQLite (node:sqlite); totals only, never coordinates
```

## Phase 1: engine (now)
1. **Streaming parser.** A chunk-fed JSON tokenizer, so a 300 MB file never becomes one string or one object tree. Format sniffing reads the first ~64 KB: iOS list / Android semanticSegments / Records.json / Semantic Location History / GPX / CSV.
2. **Normalised record.** `{t: epochMs, tzOffsetMin, lat, lng, acc?, kind: point|visit|path, placeId?}`. Each record keeps its own UTC offset, and analysis buckets by local hour. Every skipped record is counted with a reason.
3. **Analysis.**
   - Stay-point detection, then ~300 m clustering.
   - Home: weights 22:00–06:00, needs at least 3 distinct nights.
   - Work: weekday 10:00–18:00, at least 2 days, not home.
   - Trips, busiest day, nights away, furthest point.
   - Predictability: train on most days, test on held-out days, by hour of week.
   - Every finding carries evidence, a confidence score and caveats (gap warnings when a stay spans a recording gap of 3 h or more).
4. **Cleaning.**
   - Exclusion circles with a randomly shifted centre.
   - Optional: drop overnight stays, strip place IDs, blur times, reduce precision, thin points, strip Android raw signals and profile.
5. **Attacks on the cleaned copy.**
   - Re-run the home finder.
   - Trip-endpoint convergence at the hole edge.
   - Hole-centroid inference.
   - Dwell-time / last-point-of-night.
   - The report states what each attack still finds, plus the privacy-vs-usefulness numbers. The output is never called "anonymous".
6. **Generator + tests.**
   - 200+ seeded invented people: regular, night-shift, remote, student, traveller, sparse-data.
   - The accuracy suite reports the hit rate within 150 m and false guesses, per persona type.
   - Fixtures for each format, broken files, DST/time-zone and midnight crossings.

## Phase 2: web
- First screen shows the "invented person" demo already running, with a sticky label.
- The stranger's report uses tap-to-reveal bars. Attack replay is canvas, then MapLibre if the user opts in. The safer copy downloads.
- Points-only by default. An online map loads only after the user agrees, from self-hosted PMTiles with OSM credit.
- A Playwright privacy test intercepts every request and fails if any body or URL contains file bytes, coordinates or the file name.
- 100 MB timing is recorded. Lighthouse runs in CI.

## Phase 3: market research (docs/market.md), landing, pricing, "Book a check" form
## Phase 4: API, leak test, Razorpay test mode, GitHub Action
## Phase 5: launch kit

## Ground rules
- Claude commits and pushes on feature branches (Conventional Commits) and opens PRs. The owner reviews and merges; Claude never merges.
- No legal-compliance claims. Recommend a lawyer review.
