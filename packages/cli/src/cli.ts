import {
  Cleaner,
  FORMAT_NAMES,
  FormatError,
  Parser,
  ZoneResolver,
  analyseAll,
  describeReport,
  describeWarnings,
  en,
  evaluateCleaning,
  leakTest,
  planHoles,
  secureRandom,
  suggestPlaces,
  type Evaluation,
  type LeakTestResult,
  type ParseResult,
  type Report,
  type SensitivePlace,
} from "@whereleak/engine";
import { once } from "node:events";
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { parseArgs } from "node:util";

export const VERSION = "0.1.0";

export interface IO {
  out: (s: string) => void;
  err: (s: string) => void;
}

const HELP = `whereleak ${VERSION}: see what your location history gives away, then make a safer copy.
Everything runs on this computer. Nothing is uploaded.

Usage
  whereleak check <file> [--tz <zone>] [--json] [--all]
  whereleak clean <file> [-o <out>] [options]
  whereleak leaktest <file> [--original <file>] [--fail-above <percent>] [--json]

Files
  Google Timeline (iPhone or Android export), Takeout Records.json or
  Semantic Location History, GPX, or CSV with user_id,timestamp,lat,lng.

Clean options
  -o, --out <file>        Where to write the safer copy (default: <name>.safer.<ext>)
  --force                 Replace the output file if it already exists (never the original)
  --radius <m>            Circle radius around home (default 500; work uses 400)
  --place <lat,lng[,m]>   Also hide this place (repeatable)
  --no-auto               Don't hide the likely home/work automatically
  --overnight             Remove overnight stays and every point 10 pm - 6 am
  --blur <minutes>        Round times down to this many minutes
  --precision <decimals>  Round coordinates (3 ≈ 110 m grid)
  --thin <seconds>        Keep at most one point per this many seconds
  --keep-ids              Keep place IDs, labels, names and addresses
  --keep-android-extras   Keep Android raw signals (incl. Wi-Fi scans) and profile

Leak test (for companies: many users in one file)
  --original <file>       The same users before masking. Each place found in it is
                          attacked in <file>; without it, a place counts as exposed
                          when it's found with medium or high confidence
  --fail-above <percent>  Exit with code 3 if more than this share of users' homes
                          are exposed (for CI)
  Results show counts and shares only, never coordinates.

Common
  --tz <zone>             Time zone for files that don't record one (default: this computer's)
  --json                  Machine-readable output (check and leaktest)
  --all                   List every person in a multi-user file

Only check data that is yours, or that you have the right to check.
`;

class UsageError extends Error {}

export async function run(argv: string[], io: IO): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        radius: { type: "string" },
        place: { type: "string", multiple: true },
        "no-auto": { type: "boolean" },
        overnight: { type: "boolean" },
        blur: { type: "string" },
        precision: { type: "string" },
        thin: { type: "string" },
        "keep-ids": { type: "boolean" },
        "keep-android-extras": { type: "boolean" },
        force: { type: "boolean" },
        original: { type: "string" },
        "fail-above": { type: "string" },
        tz: { type: "string" },
        json: { type: "boolean" },
        all: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (e) {
    io.err(`${(e as Error).message}\n\nRun "whereleak --help" for usage.\n`);
    return 2;
  }
  const { values: o, positionals } = parsed;
  if (o.version) {
    io.out(VERSION + "\n");
    return 0;
  }
  const [cmd, file] = positionals;
  if (o.help || !cmd) {
    io.out(HELP);
    return cmd || o.help ? 0 : 2;
  }
  try {
    if (cmd !== "check" && cmd !== "clean" && cmd !== "leaktest") throw new UsageError(`Unknown command "${cmd}". Use "check", "clean" or "leaktest".`);
    if (!file) throw new UsageError(`Give a file to ${cmd}.`);
    if (!existsSync(file) || !statSync(file).isFile()) throw new UsageError(`Can't find the file ${file}.`);
    const tz = timeZone(o.tz);
    if (cmd === "check") return await check(file, tz, o, io);
    if (cmd === "leaktest") return await leaktest(file, tz, o, io);
    return await clean(file, tz, o, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message + "\n");
      return 2;
    }
    if (e instanceof FormatError) {
      io.err(
        `${e.message}\nwhereleak reads Google Timeline exports (iPhone or Android), Takeout Records.json or Semantic Location History, GPX, and CSV with user_id,timestamp,lat,lng.\n`,
      );
      return 1;
    }
    throw e;
  }
}

function timeZone(flag: string | undefined): string {
  const zone = flag ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  if (!ZoneResolver.isValid(zone)) throw new UsageError(`Unknown time zone "${zone}". Use a name like Asia/Kolkata.`);
  return zone;
}

function num(v: string | undefined, name: string, min: number, max: number): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new UsageError(`--${name} must be a number from ${min} to ${max}.`);
  return n;
}

async function parseFile(file: string, tz: string): Promise<ParseResult> {
  const p = new Parser({ timeZone: tz, fileName: basename(file) });
  for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) p.push(chunk as string);
  return p.finish();
}

const ll = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;

// ---------------------------------------------------------------------- check

async function check(file: string, tz: string, o: { json?: boolean; all?: boolean }, io: IO): Promise<number> {
  const result = await parseFile(file, tz);
  const reports = analyseAll(result);
  if (o.json) {
    io.out(JSON.stringify({ file: basename(file), format: result.format, stats: result.stats, warnings: result.warnings, reports }, null, 2) + "\n");
    return 0;
  }
  io.out(header(file, result));
  if (reports.length === 1) io.out(personReport(reports[0]!));
  else io.out(crowdReport(reports, !!o.all));
  io.out(
    "\nThese are guesses from patterns, not facts. Anyone with this file could make the same guesses.\n" +
      `Run "whereleak clean ${basename(file)}" to make a safer copy.\n`,
  );
  return 0;
}

function header(file: string, r: ParseResult): string {
  const s = r.stats;
  const skipped = Object.entries(s.skippedByReason)
    .map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`)
    .join(", ");
  let out = `\n${basename(file)}: ${FORMAT_NAMES[r.format]}\n`;
  out += `${s.records.toLocaleString()} records read` + (s.skipped ? `, ${s.skipped.toLocaleString()} skipped (${skipped})` : ", none skipped") + "\n";
  if (s.hasRawSignals) out += "Includes Android raw signals (precise points and Wi-Fi scans).\n";
  if (s.hasProfile) out += "Includes Google's location profile (frequent places).\n";
  return out;
}

function personReport(rep: Report): string {
  let out = "";
  const warn = describeWarnings(rep);
  if (warn.length) out += "\n" + warn.map((w) => `! ${w}`).join("\n") + "\n";
  for (const f of describeReport(rep, en.YOU)) {
    out += `\n■ ${f.title}${f.confidence ? ` (${f.confidence})` : ""}\n  ${f.statement}\n`;
    if (f.id === "home" && rep.home) out += `  Around ${ll(rep.home)}\n`;
    if (f.id === "work" && rep.work) out += `  Around ${ll(rep.work)}\n`;
    for (const e of f.evidence) out += `  · ${e}\n`;
    for (const c of f.caveats) out += `  ⚠ ${c}\n`;
  }
  return out;
}

function crowdReport(reports: Report[], all: boolean): string {
  const n = reports.length;
  const firm = reports.filter((r) => r.home && r.home.confidence !== "low").length;
  const any = reports.filter((r) => r.home).length;
  const work = reports.filter((r) => r.work && r.work.confidence !== "low").length;
  let out = `\n${n} people in this file.\n`;
  out += `Likely home found for ${firm} (${pct(firm / n)}) with medium or high confidence, ${any} (${pct(any / n)}) at any confidence.\n`;
  out += `Likely workplace found for ${work} (${pct(work / n)}) with medium or high confidence.\n`;
  const list = all ? reports : reports.slice(0, 20);
  out += "\nperson".padEnd(26) + "home".padEnd(10) + "work".padEnd(10) + "days\n";
  for (const r of list) {
    out += `${(r.userId ?? "-").slice(0, 24).padEnd(25)}${(r.home?.confidence ?? "none").padEnd(10)}${(r.work?.confidence ?? "none").padEnd(10)}${r.summary.days}\n`;
  }
  if (!all && n > 20) out += `… and ${n - 20} more (use --all)\n`;
  return out;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

// ------------------------------------------------------------------- leaktest

/** Exit code when --fail-above is exceeded, distinct from errors (1) and usage (2). */
export const LEAK_EXIT = 3;

async function leaktest(file: string, tz: string, o: { original?: string; "fail-above"?: string; json?: boolean }, io: IO): Promise<number> {
  const limit = num(o["fail-above"], "fail-above", 0, 100);
  if (o.original !== undefined && (!existsSync(o.original) || !statSync(o.original).isFile())) throw new UsageError(`Can't find the file ${o.original}.`);
  const masked = await parseFile(file, tz);
  const original = o.original !== undefined ? await parseFile(o.original, tz) : undefined;
  const r = leakTest(masked, original);
  const over = limit !== undefined && r.home.share * 100 > limit;
  if (o.json) {
    io.out(JSON.stringify({ file: basename(file), original: o.original !== undefined ? basename(o.original) : null, failAbove: limit ?? null, failed: over, result: r }, null, 2) + "\n");
  } else {
    io.out(leakText(file, r, o.original));
    if (limit !== undefined)
      io.out(over ? `\nFAILED: ${pct(r.home.share)} of homes exposed, above the limit of ${limit}%.\n` : `\nPassed: ${pct(r.home.share)} of homes exposed, within the limit of ${limit}%.\n`);
  }
  return over ? LEAK_EXIT : 0;
}

function leakText(file: string, r: LeakTestResult, original: string | undefined): string {
  const n = r.users;
  let out = `\nLeak test: ${basename(file)}${original ? ` against ${basename(original)}` : ""}\n${n} users.\n\n`;
  const line = (label: string, t: LeakTestResult["home"]) =>
    r.mode === "compare"
      ? `${label}: found within ${r.foundM} m for ${t.exposed} of ${n} users (${pct(t.share)}); narrowed to within ${r.closeM} m for ${t.close} more.\n`
      : `${label}: found with medium or high confidence for ${t.exposed} of ${n} users (${pct(t.share)}).\n`;
  out += line("Homes", r.home) + line("Workplaces", r.work);
  if (r.mode === "compare" && r.byAttack) {
    out += "\nHomes found within " + r.foundM + " m, by attack:\n";
    for (const [id, count] of Object.entries(r.byAttack)) out += `  ${String(count).padStart(4)}  ${en.attackName[id as keyof typeof en.attackName]}\n`;
    if (r.removedUsers) out += `\n${r.removedUsers} users have no data left in the masked file, so they count as not exposed.\n`;
    out += "\nA place counts as found when any of the six attacks lands within " + r.foundM + " m of where it was in the original.\n";
  } else {
    out += "\nWithout --original this measures how confidently each place can be guessed, not whether the guess is right.\nAdd --original <file> to attack the masked file against the unmasked one.\n";
  }
  out += "These are measurements from known attacks; a cleverer attacker could do better. Not legal advice.\n";
  return out;
}

// ---------------------------------------------------------------------- clean

interface CleanFlags {
  out?: string;
  radius?: string;
  place?: string[];
  "no-auto"?: boolean;
  overnight?: boolean;
  blur?: string;
  precision?: string;
  thin?: string;
  "keep-ids"?: boolean;
  "keep-android-extras"?: boolean;
  force?: boolean;
}

function parsePlace(s: string): SensitivePlace {
  const [a, b, c] = s.split(",").map((x) => Number(x.trim()));
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a!) > 90 || Math.abs(b!) > 180) {
    throw new UsageError(`--place needs "lat,lng" or "lat,lng,radius", got "${s}".`);
  }
  const radiusM = c !== undefined && Number.isFinite(c) && c > 0 ? c : 500;
  return { lat: a!, lng: b!, radiusM, label: "chosen place" };
}

async function clean(file: string, tz: string, o: CleanFlags, io: IO): Promise<number> {
  const radius = num(o.radius, "radius", 100, 5000);
  const blurMinutes = num(o.blur, "blur", 0, 1440) ?? 0;
  const precision = num(o.precision, "precision", 1, 6);
  const thinSeconds = num(o.thin, "thin", 0, 86400) ?? 0;

  const original = await parseFile(file, tz);
  const reports = analyseAll(original);
  const places: SensitivePlace[] = [];
  if (!o["no-auto"]) {
    for (const p of suggestPlaces(reports)) places.push(radius && p.label === "home" ? { ...p, radiusM: radius } : p);
  }
  for (const s of o.place ?? []) places.push(parsePlace(s));
  if (places.length === 0 && !o.overnight && !blurMinutes && precision === undefined && !thinSeconds) {
    io.err(
      "No likely home or work was found and no place was named, so no areas will be removed; the copy only loses identifiers and extras.\n" +
        "Use --place lat,lng to hide a place, or --overnight to remove nights.\n",
    );
  }

  const holes = planHoles(places, secureRandom());
  const opts = {
    places,
    timeZone: tz,
    removeOvernight: !!o.overnight,
    removeIds: !o["keep-ids"],
    blurMinutes,
    precisionDecimals: precision ?? null,
    thinSeconds,
    stripAndroidExtras: !o["keep-android-extras"],
  };
  const outPath = o.out ?? defaultOut(file);
  checkOutPath(file, outPath, !!o.force);

  const cleaner = new Cleaner(holes, opts, original.format, basename(file));
  try {
    await writeAtomically(outPath, async (write) => {
      for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) await write(cleaner.push(chunk as string));
      await write(cleaner.finish());
    });
  } catch (e) {
    if (e instanceof FormatError) throw e;
    io.err(`Couldn't write the safer copy to ${outPath}: ${(e as Error).message}\nNothing was written.\n`);
    return 1;
  }

  const cleaned = await parseFile(outPath, tz);
  const ev = evaluateCleaning(original, cleaned, { precisionDecimals: opts.precisionDecimals, blurMinutes });
  const st = cleaner.stats;
  let out = `\nSafer copy written to ${outPath}\n`;
  out += `Hid ${places.length} place${places.length === 1 ? "" : "s"} inside circles whose centres were moved at random.\n`;
  out += `Removed ${st.removed.inHole.toLocaleString()} records inside those circles`;
  if (st.removed.overnight) out += `, ${st.removed.overnight.toLocaleString()} overnight`;
  if (st.removed.thinned) out += `, ${st.removed.thinned.toLocaleString()} by thinning`;
  if (st.removed.androidExtras) out += `, ${st.removed.androidExtras.toLocaleString()} Android extras`;
  if (st.removed.memories) out += `, ${st.removed.memories} trip memories`;
  if (st.removed.unchecked) out += `, ${st.removed.unchecked.toLocaleString()} it couldn't check`;
  out += ".\n";
  if (st.identifiersRemoved) out += `Removed ${st.identifiersRemoved.toLocaleString()} place IDs, labels, names and addresses.\n`;
  out += evaluationText(ev);
  out +=
    "\nThis copy is safer, not anonymous. Patterns that remain can still say a lot about a person;\n" +
    "share it only with people and services you trust.\n";
  io.out(out);
  return 0;
}

/** Never write over the original, under any name; never replace another file without --force. */
function checkOutPath(file: string, outPath: string, force: boolean): void {
  if (!existsSync(outPath)) return;
  const a = statSync(file);
  const b = statSync(outPath);
  if (a.dev === b.dev && a.ino === b.ino) throw new UsageError("The safer copy can't overwrite the original. Choose another --out.");
  if (!b.isFile()) throw new UsageError(`${outPath} isn't a file. Choose another --out.`);
  if (!force) throw new UsageError(`${outPath} already exists. Use --force to replace it, or choose another --out.`);
}

/**
 * Write to a temporary file beside the target, then rename it into place, so a
 * failure part-way never leaves a half-written copy that looks complete.
 */
async function writeAtomically(outPath: string, body: (write: (s: string) => Promise<void>) => Promise<void>): Promise<void> {
  const tmp = join(dirname(outPath), `.${basename(outPath)}.${process.pid}.${Date.now()}.tmp`);
  const ws = createWriteStream(tmp, { encoding: "utf8", flags: "wx" });
  let failed: Error | null = null;
  ws.on("error", (e) => (failed = e));
  try {
    await once(ws, "open");
    await body(async (s) => {
      if (failed) throw failed;
      if (s && !ws.write(s)) await once(ws, "drain");
    });
    ws.end();
    await once(ws, "finish");
    if (failed) throw failed;
    renameSync(tmp, outPath);
  } catch (e) {
    ws.destroy();
    rmSync(tmp, { force: true });
    throw e;
  }
}

function defaultOut(file: string): string {
  const ext = extname(file) || ".json";
  return join(dirname(file), basename(file, ext) + ".safer" + ext);
}

function evaluationText(ev: Evaluation): string {
  const users = ev.users;
  let out = "\nWhat a stranger could still work out from the safer copy:\n";
  if (users.length === 1) {
    const u = users[0]!;
    if (!u.home) return out + "  No likely home was found in the original, so there was nothing to test against.\n";
    for (const a of u.home.attacks) out += `  ${en.attackName[a.id].padEnd(52)} ${en.verdictText[a.verdict](a.errorM)}\n`;
    const v = u.home.verdict;
    out +=
      v === "found"
        ? "  ⚠ Your likely home can still be found. Try a bigger --radius and --overnight.\n"
        : v === "close"
          ? "  ⚠ Your likely home can still be narrowed to a few streets. A bigger --radius and --overnight help.\n"
          : "  None of these methods found your likely home within 500 m.\n";
    const us = u.usefulness;
    out += `\nUsefulness kept: ${pct(us.fixesKept)} of points, ${pct(us.daysKept)} of days, about ${pct(us.distanceKept)} of distance travelled.\n`;
    return out;
  }
  const withHome = users.filter((u) => u.home);
  const found = withHome.filter((u) => u.home!.verdict === "found").length;
  const close = withHome.filter((u) => u.home!.verdict === "close").length;
  out += `  Of ${withHome.length} people with a likely home: still found within 150 m for ${found}, narrowed to 500 m for ${close}.\n`;
  return out;
}
