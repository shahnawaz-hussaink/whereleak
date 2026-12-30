/**
 * Times parsing + analysis of a large file, streamed like the browser does.
 * Usage: pnpm bench <file>   (make one with: pnpm sample --big 100)
 */
import { createReadStream, statSync } from "node:fs";
import { resolve } from "node:path";
import { Parser } from "../src/parse";
import { analyse } from "../src/analyse/analyse";

// pnpm runs this inside packages/engine; resolve paths from where you typed the command.
const arg = process.argv[2];
const file = arg ? resolve(process.env.INIT_CWD ?? process.cwd(), arg) : null;
if (!file) {
  console.error("Usage: pnpm bench <file>");
  process.exit(1);
}
const mb = statSync(file).size / 1e6;
const t0 = performance.now();
const parser = new Parser({ timeZone: "Asia/Kolkata", fileName: file });
let peak = 0;
for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) {
  parser.push(chunk as string);
  peak = Math.max(peak, process.memoryUsage().heapUsed);
}
const result = parser.finish();
const t1 = performance.now();
const reports = result.datasets.map((d) => analyse(d));
const t2 = performance.now();
peak = Math.max(peak, process.memoryUsage().heapUsed);

console.log(`file: ${mb.toFixed(1)} MB, ${result.stats.records.toLocaleString()} records, ${result.stats.skipped} skipped`);
console.log(`parse:   ${((t1 - t0) / 1000).toFixed(2)} s  (${(mb / ((t1 - t0) / 1000)).toFixed(0)} MB/s)`);
console.log(`analyse: ${((t2 - t1) / 1000).toFixed(2)} s`);
console.log(`peak JS heap: ${(peak / 1e6).toFixed(0)} MB`);
console.log(`home found: ${reports[0]?.home ? "yes" : "no"}`);
