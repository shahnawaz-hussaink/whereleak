/** The audit report: a self-contained HTML page made from stored totals only (no coordinates exist to show). */
import type { LeakTestResult } from "@whereleak/engine";
import { en } from "@whereleak/engine";

type Summary = Omit<LeakTestResult, "rows">;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function auditReport(id: string, createdAt: number, s: Summary): string {
  const when = new Date(createdAt).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const method =
    s.mode === "compare"
      ? `Each user's likely home and workplace were found in the original data. Six attacks then tried to find them again in the masked data. A place counts as exposed when any attack landed within ${s.foundM} m, and as narrowed down within ${s.closeM} m.`
      : `Only one dataset was given. A place counts as exposed when whereleak could find it with medium or high confidence. This measures how guessable places are, not whether each guess is right.`;
  const attacks = s.byAttack
    ? `<h2>Homes found by each attack</h2><table><thead><tr><th>Attack</th><th>Homes within ${s.foundM} m</th></tr></thead><tbody>${Object.entries(s.byAttack)
        .map(([k, v]) => `<tr><td>${esc(en.attackName[k as keyof typeof en.attackName])}</td><td>${v}</td></tr>`)
        .join("")}</tbody></table>`
    : "";
  const row = (label: string, t: Summary["home"]) =>
    `<tr><td>${label}</td><td>${t.exposed} of ${s.users}</td><td><strong>${pct(t.share)}</strong></td>${s.mode === "compare" ? `<td>${t.close}</td>` : ""}</tr>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>whereleak leak test ${esc(id)}</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1rem;color:#111;background:#f7f4ec}h1{font:900 2rem/1.1 Georgia,serif}table{border-collapse:collapse;width:100%;margin:1rem 0}th,td{text-align:left;padding:.4rem .5rem;border-bottom:1px solid #1113}.note{border-left:4px solid #ffe500;padding-left:.75rem}</style>
</head><body>
<h1>Location leak test</h1>
<p>Report ${esc(id)} · ${when} · ${s.users} users · ${s.mode === "compare" ? "masked data attacked against the original" : "one dataset"}</p>
<table><thead><tr><th></th><th>Exposed</th><th>Share of users</th>${s.mode === "compare" ? `<th>Narrowed to ${s.closeM} m</th>` : ""}</tr></thead>
<tbody>${row("Homes", s.home)}${row("Workplaces", s.work)}</tbody></table>
${s.removedUsers ? `<p>${s.removedUsers} ${s.removedUsers === 1 ? "user" : "users"} had no data left in the masked data and count as not exposed.</p>` : ""}
${attacks}
<h2>Method</h2><p>${method}</p>
<h2>Limits</h2><ul><li>These results come from the attacks whereleak knows. A cleverer attacker could do better, so a low number is good news, not a guarantee.</li><li>The data was processed in memory and not kept. This report holds totals only; no location or user identifier was stored.</li></ul>
<p class="note">This is a measurement, not legal advice, and it doesn't certify compliance with the DPDP Act or any other law. Have a lawyer review your obligations.</p>
</body></html>
`;
}
