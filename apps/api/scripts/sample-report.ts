/**
 * Make the sample audit report for outreach, from the invented 20-user file
 * only: clean it with the default settings, attack the masked copy against
 * the original, and render the same report the API serves. The cleaning uses
 * a fixed seed, so the numbers are the same on every run.
 *   pnpm --filter @whereleak/api report:sample [-- --out <file>]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { analyseAll, cleanString, leakSummary, leakTest, parseString, planHoles, seededRandom, suggestPlaces } from "@whereleak/engine";
import { auditReport } from "../src/report";

const SAMPLE = fileURLToPath(new URL("../../../packages/sample/fixtures/sample-company-20-users.csv", import.meta.url));
const DEFAULT_OUT = fileURLToPath(new URL("../../../docs/launch/sample-report.html", import.meta.url));
const SEED = 20_270_513;
const NOTE =
  '<p class="note"><strong>Sample report, made from invented data.</strong> The 20 users are invented people whose places are public landmarks, not real customers. Their trips were cleaned with whereleak\'s default settings, then attacked. Real data is messier, so real results will differ.</p>';

export function sampleReport(now: number, seed = SEED): string {
  const text = readFileSync(SAMPLE, "utf8");
  const original = parseString(text, { timeZone: "UTC", fileName: "sample-company-20-users.csv" });
  const places = suggestPlaces(analyseAll(original));
  const opts = {
    places,
    timeZone: "UTC",
    removeOvernight: false,
    removeIds: true,
    blurMinutes: 0,
    precisionDecimals: null,
    thinSeconds: 0,
    stripAndroidExtras: true,
  };
  const { output } = cleanString(text, planHoles(places, seededRandom(seed)), opts, original.format);
  const masked = parseString(output, { timeZone: "UTC", fileName: "sample-company-20-users.masked.csv" });
  const html = auditReport("sample", now, leakSummary(leakTest(masked, original)));
  return html.replace("<h1>Location leak test</h1>", `<h1>Location leak test</h1>\n${NOTE}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // pnpm passes the "--" in `report:sample -- --out …` on to the script; drop it.
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const out = values.out ?? DEFAULT_OUT;
  writeFileSync(out, sampleReport(Date.now()));
  process.stdout.write(`Sample report written to ${out}\n`);
}
