/** Prints what each attack still finds after cleaning. Usage: pnpm privacy [people=30] */
import { CONFIGS, runPrivacy } from "./privacy-lib";

const n = Number(process.argv[2] ?? 30);
const pct = (x: number) => `${Math.round(x * 100)}%`;
for (const [name, config] of Object.entries(CONFIGS)) {
  const r = runPrivacy(n, config);
  console.log(`\n${name}: ${r.people} invented office workers`);
  console.log(`  home found within 150 m by any attack: ${pct(r.homeFoundByAny)} (before cleaning: ${pct(r.before.homeFoundByAny)})`);
  console.log(`  home narrowed to within 500 m:        ${pct(r.homeCloseByAny)}`);
  console.log(`  usefulness kept: fixes ${pct(r.usefulness.fixesKept)}, days ${pct(r.usefulness.daysKept)}, distance ${pct(r.usefulness.distanceKept)}`);
  console.log("  attack".padEnd(18), "found".padStart(6), "close".padStart(6), "missed".padStart(7), "nothing".padStart(8), "median error".padStart(13));
  for (const row of r.rows) {
    console.log(
      "  " + row.attack.padEnd(16),
      String(row.found).padStart(6),
      String(row.close).padStart(6),
      String(row.missed).padStart(7),
      String(row.nothing).padStart(8),
      (row.medianErrorM === null ? "-" : row.medianErrorM + " m").padStart(13),
    );
  }
}
