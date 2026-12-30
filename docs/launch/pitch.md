---
marp: true
paginate: true
title: whereleak, six slides
style: |
  section { background: #f7f3ea; color: #111; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 26px; padding: 56px 64px; border-top: 14px solid #111; }
  h1 { color: #111; font-family: Georgia, "Times New Roman", serif; font-size: 50px; line-height: 1.1; margin-bottom: 0.4em; }
  h1 strong, mark { background: #ffe500; color: #111; padding: 0 0.15em; }
  .src { font-size: 16px; color: #444; position: absolute; bottom: 28px; left: 64px; right: 64px; }
  .tag { font-size: 15px; font-weight: 700; letter-spacing: 0.08em; background: #111; color: #ffe500; padding: 2px 8px; }
  table { font-size: 22px; }
  table, table tr, table th, table td { background: transparent !important; }
  table th, table td { border: 0; border-bottom: 2px solid #111; }
  table thead th { border-bottom: 4px solid #111; }
---

<!--
Present with Marp: `npx @marp-team/marp-cli docs/launch/pitch.md --pdf`,
or the "Marp for VS Code" extension. Every number is tagged:
MEASURED (our own runs, on invented data), SOURCED (link on the slide) or
ESTIMATE (reasoning, not fact). See docs/market.md for all sources.
-->

# Masking names doesn't hide **where people live**

Delivery, ride and field-staff apps keep millions of trips. They drop names and phone numbers, then share the trips with analysts and vendors.

The trips still start and end at home.

- Four random points in time and place were enough to single out **95% of 1.5 million people** <span class="tag">SOURCED</span>
- In 2021, about **18 crore** Domino's India orders were exposed, with customers' GPS locations next to phone numbers <span class="tag">SOURCED</span>

<div class="src">de Montjoye et al., Scientific Reports, 2013 (pmc.ncbi.nlm.nih.gov/articles/PMC3607247). Domino's: Inc42 and Have I Been Pwned, press reports.</div>

---

# The proof: **16 of 20** homes found in one command

On an invented company file of 20 users, whose "homes" are public landmarks:

| | Homes found | Workplaces found |
|---|---|---|
| Raw trips, no masking | 16 of 20 (80%) | 14 of 20 (70%) |
| After whereleak's own default cleaning | 2 of 20 (10%) within 150 m, range 0 to 8 | 1 of 20, range 0 to 3 |

<span class="tag">MEASURED</span> Median of 50 cleaning runs; the holes move at random, so every run differs. About 10 more homes (6 to 14) were still narrowed to a few streets (500 m).

Even our own cleaning leaks. That's the point: **measure it, don't assume it.**

<div class="src">Reproduce: whereleak leaktest on packages/sample/fixtures/sample-company-20-users.csv. Invented data is tidier than real life; real-world rates are unknown until a company runs it on its own data.</div>

---

# One engine, three ways to run it

1. **For anyone, free:** drop a Google Timeline export into the browser. It shows what a stranger could guess, then makes a safer copy. The file never leaves the device; a test fails if any request carries it.
2. **For companies, free:** the CLI and the GitHub Action run on the company's own machines. `whereleak leaktest masked.csv --original raw.csv --fail-above 5` fails the build when too many homes can be found.
3. **For companies, paid:** a hosted API and a printable audit report, totals only, never coordinates.

Six known attacks; each result is a share of users, never a map of them.

<div class="src">Open source, AGPL-3.0. The output is called "safer", never "anonymous".</div>

---

# Who pays, and why now

**Indian companies that store users' trips or live location:** delivery, quick commerce, cab and bike taxi, field-staff and attendance apps, fitness, dating, logistics. <span class="tag">ESTIMATE</span>

- **Who signs off:** the CTO or a founder; at larger firms the DPO or CISO, with legal <span class="tag">ESTIMATE</span>
- **The date:** the DPDP Act's main duties for Data Fiduciaries, including reasonable security safeguards, start on **13 May 2027** <span class="tag">SOURCED</span>
- **The stakes:** penalties of up to ₹250 crore for failing to take reasonable security safeguards; ceilings, not fixed fines <span class="tag">SOURCED</span>
- **What they do today:** hash names, keep raw trips, buy a general readiness package. Few measure whether a masked trip still points to a home <span class="tag">ESTIMATE</span>

<div class="src">PIB releases on the DPDP Rules; TCSA, Taxmann and KPMG roadmaps; DPDPA Schedule. whereleak gives evidence for a company's own security work. It doesn't make anyone compliant. Have a lawyer review any compliance use.</div>

---

# Pricing: individuals free, companies pay

| | Price | |
|---|---|---|
| **Personal** | Free | Full report, safer copy, map, CLI. Basic safety is never behind payment. |
| **One-time check** | **₹15,000** launch price, first five companies | Then ₹25,000 to ₹50,000 by data size <span class="tag">ESTIMATE</span> |
| **Business, monthly** | ₹5,000 to ₹20,000 | Hosted API and reports. Build out only after checks sell <span class="tag">ESTIMATE</span> |
| **Pro, one-time** | On hold | Free viewers already exist |

General DPDP readiness packages start at ₹25,000 to ₹49,999 <span class="tag">SOURCED</span>. No tool we found runs this specific test.

<div class="src">Readiness prices: Legismith, dcomply (vendor marketing). Payments run through Razorpay, in test mode until approved.</div>

---

# The ask

**One masked export. Run on your own machines. A 30-minute call to read the result together.**

The next two weeks <span class="tag">ESTIMATE</span>:

- Write to 30 companies in the segments on slide 4
- **Pass mark:** 5 replies, 3 calls, 1 paid check at ₹15,000
- Below that, change the message or the segment before building more

What we'd like from you: an introduction to one CTO, DPO or founder whose company keeps trips.

<div class="src">Contact: [booking link]. All results so far are from invented data. Not legal advice.</div>
