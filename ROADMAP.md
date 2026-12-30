# Roadmap

Ideas 1 to 3 are built (the Stranger's report, the attack replay and the
"how few points?" slider). The rest are below, with a rough effort and value,
followed by an honest critique of all twelve. Effort: S = days, M = 1 to 2
weeks, L = a month or more. Value is an **estimate**, not a measurement.

## From the brief

| # | Idea | Effort | Value | Phase |
|---|---|---|---|---|
| 4 | **Shareable result card.** No map and no location, only lines like "Home found in 4 seconds" and "10 points were enough". | S | Medium: free word of mouth | 5 |
| 5 | **Company leak test.** Upload or run on a CSV of many users; get the % whose homes can be found, before and after cleaning. | M (the engine already does most of it) | High: this is the product companies would pay for | 4 |
| 6 | **GitHub Action.** Fail a build if a test or analytics dataset exposes homes above a threshold. | S, on top of the CLI | Medium: sticky for engineering teams, small market | 4 |
| 7 | **Live preview.** What an app learns about you after 1, 7 and 30 days of tracking. | M | Medium: a strong explainer for people and for sales decks | Later |

## Five more of my own

| # | Idea | Effort | Value |
|---|---|---|---|
| 8 | **Fitness route check before posting.** Drop a run or ride (GPX) before sharing it publicly; test whether the start and end "privacy zones" still give away the home. Our hole-edge and trip-ends attacks are exactly the attack on these zones. | S | High for individuals, with a clear moment of use |
| 9 | **Retention simulator.** For companies: "if you kept 30 days instead of 365, homes found would drop from X% to Y%". Evidence for their own data-minimisation and retention decisions. | S to M | High: it turns a vague duty into a number |
| 10 | **Vendor-share check.** Before a company sends masked trips to an analytics vendor or researcher, run the leak test on exactly that export and attach the report to the data-sharing agreement. | S (a CLI mode plus a report template) | Medium to high: a specific, repeatable moment to sell into |
| 11 | **Hindi version with plain-language audio.** The whole personal report in Hindi, read aloud, for people who don't read English comfortably. | M, plus native review | High reach in India, but no revenue |
| 12 | **Aggregate-only export.** Turn a dataset into counts per area and hour, with small cells suppressed, for teams that only need demand maps, not individual trips. | M | Medium: often the safest answer is "don't share trips at all" |

## Critique of all twelve

1. **Stranger's report (built).** Strong first impression and honest framing. Risk: the redaction bars are a gimmick on a second visit. "Reveal everything" helps. Measure whether people reveal everything at once; if they do, the bars are decoration.
2. **Attack replay (built).** Makes the abstract concrete. Risk: on a real file, the replay draws the person's own home on screen, so someone looking over their shoulder sees it. The pin only appears after a reveal, but a "hide the map" toggle is worth adding.
3. **How few points (built).** The most persuasive single number we have. Risk: our "crude guess" is weaker than real attacks, so it *understates* the danger, and the copy says so. It must never be read as "with fewer than N points you're safe".
4. **Shareable card.** Cheap growth, but a card saying "my home was found in 4 seconds" invites the question "where?" and could nudge people to share more. Keep it strictly numbers, and test whether anyone actually shares it before polishing.
5. **Company leak test.** The core of the business. The hard part isn't the code, it's trust: companies won't upload user data. Lead with "runs on your machines" (the CLI) and only offer the hosted API for those who prefer it.
6. **GitHub Action.** Elegant for engineers. Few companies keep realistic location test data in a repository, and those that do may be breaking their own rules already. Small market. Build it because it's cheap, not because it will sell.
7. **Live preview.** Good for explaining, but it needs either the person's own long history (which they already have) or simulated data (less convincing). Probably best as a sales and education piece, not a product feature.
8. **Fitness route check.** The clearest consumer use case, because there's a moment ("about to post this run"). Weakness: fitness apps already offer privacy zones, so people may assume they're covered. Our job would be to show, kindly, that a fixed zone can be beaten. That's real, but it's a message people may not want to hear.
9. **Retention simulator.** Possibly the most useful thing for a company's privacy lead, because it answers "how long should we keep this?" with evidence. Risk: it can be read as legal advice about retention periods. It must stay a measurement, with legal judgement left to their lawyer.
10. **Vendor-share check.** Narrow but very sellable, because it attaches to a document someone already has to sign. Risk: it becomes a rubber stamp ("whereleak said it was fine"). Reports must state what was tested and what wasn't.
11. **Hindi with audio.** Right for an Indian product and in line with the brief. No revenue, and translation of guesses ("probably", "likely") must be careful, or uncertainty is lost. Needs a native speaker's review before release.
12. **Aggregate-only export.** Often the most private answer, but it's also what every analytics team already half-does, and it competes with established tools. Worth it only as part of the leak test ("you don't need trips for this; here are counts instead").

**Order I'd suggest:** 5 and 10 first (they test whether companies pay),
then 9, then 6. On the personal side, 8 and 11, with 4 only if people ask to
share. Leave 7 and 12 until there's demand.
