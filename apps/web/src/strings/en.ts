/**
 * Every word the web app shows, in one place, so a Hindi catalogue (hi.ts) can
 * replace it. Guesses are always phrased as guesses. The output is never
 * called "anonymous".
 */
import type { AttackId, Verdict } from "@whereleak/engine";

const n = (x: number) => x.toLocaleString("en-IN");
const pct = (x: number) => `${Math.round(x * 100)}%`;
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

export const en = {
  lang: "en",
  brand: "whereleak",
  tagline: "See what your location data gives away, then fix it.",
  theme: { toLight: "Switch to light theme", toDark: "Switch to dark theme" },

  demo: {
    label: "Invented person",
    banner: "You're looking at an invented person, not real data. Every place is a public landmark.",
    short: "Not real data.",
    useMine: "Check my own file",
  },

  drop: {
    title: "Check your own file",
    body: "Drop a Google Timeline export (iPhone or Android), Takeout Records.json or Semantic Location History, a GPX track, or a CSV with user_id, timestamp, lat, lng.",
    button: "Choose a file",
    or: "or drop it here",
    private: "Your file stays on this device. It is read by this page, in your browser, and never uploaded. You can switch off your internet and it still works.",
    own: "Only check data that is yours, or that you have the right to check.",
    howTo: "How do I get my file?",
    howToBody: [
      "Android: Settings → Location → Location services → Timeline → Export Timeline data.",
      "iPhone: Google Maps → your profile → Your Timeline → ⋯ → Location & privacy settings → Export Timeline data.",
      "Older Google accounts: takeout.google.com → Location History.",
    ],
  },

  progress: {
    reading: (done: number, total: number) => `Reading ${pct(total ? done / total : 0)}`,
    analysing: "Working out what a stranger could guess…",
    cleaning: (done: number, total: number) => `Making the safer copy ${pct(total ? done / total : 0)}`,
    attacking: "Attacking the safer copy to see what still leaks…",
    cancel: "Cancel",
  },

  errors: {
    unknownFormat: "This doesn't look like a location history file whereleak can read.",
    noData: "This file has no location records.",
    generic: (m: string) => `Something went wrong: ${m}`,
    tryAgain: "Try another file",
  },

  summary: {
    title: (isDemo: boolean) => (isDemo ? "What a stranger could work out about this invented person" : "What a stranger could work out from your file"),
    facts: (days: number, fixes: number, format: string) => `${n(days)} days · ${n(fixes)} location points · ${format}`,
    skipped: (count: number) => `${n(count)} records were skipped because they were broken or incomplete.`,
    person: "Person in this file",
    personName: (id: string | null, i: number) => id ?? `Person ${i + 1}`,
    time: (ms: number) => `Worked out on this device in ${(ms / 1000).toFixed(1)} s.`,
  },

  report: {
    intro: "Each finding is hidden. Reveal them one at a time to see what someone with this file could guess. They are guesses, with reasons, not facts.",
    tapToReveal: "Tap to reveal",
    reveal: (title: string) => `Tap to reveal: ${title}`,
    revealAll: "Reveal everything",
    hideAll: "Hide everything",
    why: "Why this guess",
    caveats: "Be careful",
    pin: "Map pin someone could use",
    nothing: "Nothing to show.",
  },

  map: {
    label: (count: number) => `Map of ${n(count)} location points`,
    pointsOnly: "Points only: no map is downloaded, so nothing about where you're looking leaves this device.",
    streetMap: "Show a street map",
    streetConsent:
      "A street map downloads map pictures (tiles) for the area on screen from this site's map server. That server could see which area you looked at, though not your file. Continue?",
    streetYes: "Load the street map",
    streetNo: "Keep points only",
    streetMissing: "Street maps aren't set up on this copy of whereleak yet. The points-only view works fully offline.",
    credit: "Map data © OpenStreetMap contributors",
    outlineCredit: "Coastlines: Natural Earth (public domain)",
    home: "Likely home",
    work: "Likely work",
    removed: "Removed area",
    guess: "Attacker's guess",
  },

  few: {
    title: "How few points give it away?",
    body: "A stranger doesn't need your whole history. Slide to give them only a handful of random points from this file, and see how often a crude guess still lands on the likely home.",
    slider: "Random points given to the stranger",
    result: (points: number, share: number, median: number | null) =>
      `With ${n(points)} random points, the guess lands within 150 m of the likely home in ${pct(share)} of tries${median !== null ? ` (typically ${km(median)} off)` : ""}.`,
    none: "No likely home was found, so there is nothing to test this against.",
    method: "Method: pick that many points at random, keep the ones recorded at night (10 pm to 6 am) if there are any, and guess the busiest 300 m spot. Repeated 25 times.",
  },

  clean: {
    title: "Make a safer copy",
    intro: "Choose what to remove. You get the same kind of file back, then we attack it the way a stranger would to show what still leaks.",
    places: "Areas to remove",
    placeName: (label: string) => (label === "home" ? "Around the likely home" : label === "work" ? "Around the likely workplace" : `Around the place labelled “${label}”`),
    radius: "Radius",
    noPlaces: "No likely home or workplace was found, so no areas will be removed unless you choose other options.",
    shifted: "Each area's centre is moved at random, so the gap in the file doesn't point at the place itself.",
    overnight: "Remove nights (every point from 10 pm to 6 am, and stays that overlap the night)",
    blur: "Round times down",
    blurOff: "Keep exact times",
    minutes: (m: number) => `to ${m} minutes`,
    precision: "Round coordinates",
    precisionOff: "Keep full precision",
    decimals: (d: number) => `to ${d} decimals (about ${km(111_320 * 10 ** -d)})`,
    thin: "Thin points",
    thinOff: "Keep every point",
    seconds: (s: number) => (s >= 60 ? `one per ${s / 60} min` : `one per ${s} s`),
    ids: "Remove place IDs, names, labels and addresses",
    android: "Remove Android raw signals (including Wi-Fi scans) and the frequent-places profile",
    go: "Make the safer copy",
    again: "Make it again with these settings",
  },

  result: {
    title: "Your safer copy",
    download: (name: string, bytes: number) => `Download ${name} (${bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`})`,
    notAnonymous:
      "This copy is safer, not anonymous. Patterns that remain can still say a lot about a person. Share it only with people and services you trust.",
    home: "Likely home",
    work: "Likely workplace",
    before: "Original file",
    after: "Safer copy",
    found: (by: number, of: number) => `Found by ${by} of ${of} attacks`,
    close: "Narrowed to a few streets",
    safe: "No attack got within 500 m",
    none: "Nothing to protect",
    useful: "What's still useful",
    kept: (fixes: number, days: number, dist: number) => `${pct(fixes)} of points, ${pct(days)} of days and ${pct(dist)} of distance travelled are still in the copy.`,
    removed: (r: { inHole: number; overnight: number; thinned: number; androidExtras: number; memories: number; unchecked: number }, ids: number) =>
      [
        r.inHole && `${n(r.inHole)} records inside the removed areas`,
        r.overnight && `${n(r.overnight)} overnight`,
        r.thinned && `${n(r.thinned)} by thinning`,
        r.androidExtras && `${n(r.androidExtras)} Android extras`,
        r.memories && `${n(r.memories)} trip memories`,
        r.unchecked && `${n(r.unchecked)} that couldn't be checked`,
        ids && `${n(ids)} identifiers`,
      ]
        .filter(Boolean)
        .join(", ") || "Nothing needed removing.",
    removedLabel: "Removed",
    time: (ms: number) => `Cleaned and attacked on this device in ${(ms / 1000).toFixed(1)} s.`,
  },

  replay: {
    title: "Attack replay",
    intro: "Six ways a stranger might still find the place in your safer copy. Step through them to see what each one looked at and how close it got.",
    target: "Place under attack",
    prev: "Previous attack",
    next: "Next attack",
    play: "Play",
    pause: "Pause",
    step: (i: number, of: number) => `Attack ${i} of ${of}`,
    distance: (m: number) => `${km(m)} from the real spot`,
    what: {
      rerun_finder: "Run whereleak's own home finder on the safer copy.",
      hole_edge: "Trips stop at the edge of a removed area. Look for an empty circle lined with trip ends from many directions.",
      night_edges: "Take the last point before each night's silence and the first point after it, and look for where they bunch up.",
      rim_projection: "A trip that vanishes was heading somewhere. Extend its last stretch by whereleak's default circle size and see where those lines pile up.",
      trip_ends: "Find the spot where runs of data most often start and stop.",
      labels_left: "Read any labels and place IDs still in the file. A place ID can be looked up directly.",
    } satisfies Record<AttackId, string>,
    verdict: {
      found: "Still found",
      close: "Narrowed down",
      missed: "Missed",
      nothing: "Found nothing",
    } satisfies Record<Verdict, string>,
  },

  footer: {
    private: "No analytics, no trackers, no uploads. Everything happens on this device.",
    own: "Only check data that is yours, or that you have the right to check. Don't use this to look up or track another person.",
    legal: "whereleak doesn't make your data compliant with any law. For legal questions, ask a lawyer.",
    source: "Open source under the AGPL",
  },
};

export type Strings = typeof en;
