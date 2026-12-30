/**
 * Runs the engine off the main thread. The file is read here as a stream and
 * never leaves this worker except as the safer copy the person downloads.
 * This worker has no network code at all.
 */
import {
  Cleaner,
  FORMAT_NAMES,
  FormatError,
  Parser,
  analyseAll,
  describeReport,
  describeWarnings,
  en,
  evaluateCleaning,
  howFewPoints,
  narrowDown,
  planHoles,
  secureRandom,
  seededRandom,
  suggestPlaces,
  type Dataset,
  type ParseResult,
  type Report,
  type TargetPlaces,
} from "@whereleak/engine";
import { WRITERS, simulate } from "@whereleak/sample";
import type { Analysed, CleanChoice, Cleaned, PointCloud, Request, Response, Source, Stage } from "./protocol";

interface Scope {
  postMessage(message: Response, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Request>) => void) | null;
}
const scope = self as unknown as Scope;

/** Most points drawn per person; plenty for a picture, small to send. */
const MAX_DRAWN = 20_000;
/** Seed for the "how few points" trials, so the slider shows the same numbers each time. */
const FEW_POINTS_SEED = 1;
/** The invented person shown on first load. */
const DEMO = { seed: 42, persona: "office" as const, days: 56 };

let state: {
  file: Blob;
  fileName: string;
  timeZone: string;
  original: ParseResult;
  reports: Report[];
} | null = null;

const post = (m: Response, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

/**
 * Jobs with an id below this stop at their next chunk. Cancelling this way
 * keeps the same worker alive, so the app still works offline: a fresh worker
 * would have to download its script again.
 */
let abortBelow = 0;
class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}
const checkCancelled = (id: number) => {
  if (id < abortBelow) throw new Cancelled();
};

/** Read a file as text, chunk by chunk, reporting progress in bytes. */
async function* read(file: Blob, id: number, stage: Stage): AsyncGenerator<string> {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder("utf-8");
  let done = 0;
  let reported = 0;
  for (;;) {
    if (id < abortBelow) {
      await reader.cancel();
      throw new Cancelled();
    }
    const r = await reader.read();
    if (r.done) break;
    done += r.value.byteLength;
    yield decoder.decode(r.value, { stream: true });
    if (done - reported >= 2 * 1024 * 1024) {
      reported = done;
      post({ type: "progress", id, stage, done, total: file.size });
    }
  }
  const tail = decoder.decode();
  if (tail) yield tail;
  post({ type: "progress", id, stage, done: file.size, total: file.size });
}

function pointsOf(d: Dataset): PointCloud {
  const f = d.fixes;
  const step = Math.max(1, Math.ceil(f.n / MAX_DRAWN));
  const out = new Float32Array(Math.ceil(f.n / step) * 2);
  let j = 0;
  for (let i = 0; i < f.n; i += step) {
    out[j++] = f.lat[i]!;
    out[j++] = f.lng[i]!;
  }
  return out;
}

function demoSource(): { file: Blob; fileName: string; timeZone: string } {
  const person = simulate(DEMO);
  const text = WRITERS["google-android"](person);
  return { file: new Blob([text], { type: "application/json" }), fileName: "invented-person.json", timeZone: person.zone };
}

async function analyse(id: number, source: Source, timeZone: string): Promise<Analysed> {
  const t0 = performance.now();
  const isDemo = source.kind === "demo";
  const src = isDemo ? demoSource() : { file: source.file, fileName: source.file.name, timeZone };
  const parser = new Parser({ fileName: src.fileName, timeZone: src.timeZone });
  for await (const chunk of read(src.file, id, "reading")) parser.push(chunk);
  checkCancelled(id);
  post({ type: "progress", id, stage: "analysing", done: 0, total: 1 });
  const original = parser.finish();
  if (original.datasets.length === 0) throw new FormatError("not_location_data");
  const reports = analyseAll(original);
  state = { ...src, original, reports };

  let main = 0;
  original.datasets.forEach((d, i) => {
    if (d.fixes.n > original.datasets[main]!.fixes.n) main = i;
  });
  const subject = isDemo ? en.THEY : en.YOU;
  const people = original.datasets.map((d, i) => {
    const report = reports[i]!;
    return {
      userId: d.userId,
      fixes: d.fixes.n,
      report,
      findings: describeReport(report, subject),
      points: pointsOf(d),
      fewPoints: i === main ? fewPoints(i) : null,
      narrowing: narrowDown(d),
    };
  });
  return {
    isDemo,
    fileName: src.fileName,
    format: original.format,
    formatName: FORMAT_NAMES[original.format],
    stats: original.stats,
    warnings: describeWarnings(reports[main]!),
    people,
    main,
    suggested: suggestPlaces(reports),
    ms: Math.round(performance.now() - t0),
  };
}

function fewPoints(person: number) {
  const d = state?.original.datasets[person];
  const home = state?.reports[person]?.home;
  return d && home ? howFewPoints(d, home, seededRandom(FEW_POINTS_SEED)) : null;
}

async function clean(id: number, choice: CleanChoice): Promise<Cleaned> {
  if (!state) throw new Error("Nothing to clean yet.");
  const t0 = performance.now();
  const { file, fileName, timeZone, original, reports } = state;
  const holes = planHoles(choice.places, secureRandom());
  const cleaner = new Cleaner(holes, { ...choice, timeZone }, original.format, fileName);
  // Re-read the cleaned copy as it is written, so it can be attacked straight away.
  const reparse = new Parser({ format: original.format, timeZone });
  const parts: string[] = [];
  const emit = (s: string) => {
    if (!s) return;
    parts.push(s);
    reparse.push(s);
  };
  for await (const chunk of read(file, id, "cleaning")) emit(cleaner.push(chunk));
  emit(cleaner.finish());
  checkCancelled(id);
  post({ type: "progress", id, stage: "attacking", done: 0, total: 1 });
  const cleaned = reparse.finish();
  const targets = new Map<string | null, TargetPlaces>(reports.map((r) => [r.userId, { home: r.home, work: r.work }]));
  const evaluation = evaluateCleaning(original, cleaned, { targets, precisionDecimals: choice.precisionDecimals, blurMinutes: choice.blurMinutes });
  const points = original.datasets.map((o) => {
    const c = cleaned.datasets.find((d) => d.userId === o.userId);
    return c ? pointsOf(c) : new Float32Array(0);
  });
  const dot = fileName.lastIndexOf(".");
  const safeName = dot > 0 ? `${fileName.slice(0, dot)}.safer${fileName.slice(dot)}` : `${fileName}.safer`;
  const type = original.format === "gpx" ? "application/gpx+xml" : original.format === "csv" ? "text/csv" : "application/json";
  return {
    blob: new Blob(parts, { type }),
    fileName: safeName,
    removed: { ...cleaner.stats.removed },
    identifiersRemoved: cleaner.stats.identifiersRemoved,
    evaluation,
    holes: holes.map((h) => ({ lat: h.lat, lng: h.lng, radiusM: h.radiusM })),
    points,
    ms: Math.round(performance.now() - t0),
  };
}

async function handle(req: Request): Promise<void> {
  try {
    if (req.type === "analyse") {
      const result = await analyse(req.id, req.source, req.timeZone);
      post({ type: "analysed", id: req.id, result }, result.people.map((p) => p.points.buffer as ArrayBuffer));
    } else if (req.type === "cancel") {
      return;
    } else if (req.type === "fewPoints") {
      post({ type: "fewPoints", id: req.id, result: fewPoints(req.person) });
    } else {
      const result = await clean(req.id, req.choice);
      post({ type: "cleaned", id: req.id, result }, result.points.map((p) => p.buffer as ArrayBuffer));
    }
  } catch (e) {
    post({ type: "error", id: req.id, message: e instanceof Error ? e.message : String(e), unknownFormat: e instanceof FormatError });
  }
}

// One job at a time, in order. A cancel, or a new file, stops older jobs at once.
let queue = Promise.resolve();
scope.onmessage = (e) => {
  const req = e.data;
  if (req.type === "cancel" || req.type === "analyse") abortBelow = req.id;
  if (req.type === "cancel") return;
  queue = queue.then(() => handle(req));
};
