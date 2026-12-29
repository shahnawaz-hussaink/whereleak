/** Prints the accuracy table. Usage: pnpm accuracy [peoplePerPersona=30] */
import { runCrowd, summarise, HIT_M } from "./accuracy-lib";

const per = Number(process.argv[2] ?? 30);
const t0 = performance.now();
const scores = runCrowd(per);
const rows = summarise(scores);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

console.log(`\nAccuracy on ${scores.length} invented people (hit = within ${HIT_M} m)\n`);
console.log("persona".padEnd(18), "people".padStart(6), "home hit".padStart(9), "work hit".padStart(9), "home wrong".padStart(11), "work wrong".padStart(11), "no home".padStart(8));
for (const r of rows) {
  console.log(
    r.persona.padEnd(18),
    String(r.people).padStart(6),
    pct(r.homeHit).padStart(9),
    pct(r.workHit).padStart(9),
    String(r.homeWrong).padStart(11),
    String(r.workWrong).padStart(11),
    String(r.noHome).padStart(8),
  );
}
console.log(`\nRemote workers: "work hit" means correctly finding no workplace.`);
console.log(`Took ${((performance.now() - t0) / 1000).toFixed(1)} s.`);

const target = rows.at(-1)!;
if (target.homeHit < 0.95 || target.workHit < 0.95) {
  console.error(`\nBelow the 95% target on regular personas.`);
  process.exit(1);
}
