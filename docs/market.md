# Market check

Written 30 December 2026. All links were read on that date. Every number is
marked **[sourced]** (with its link) or **[estimate]** (my own reasoning, not
a fact). There are no invented customers, testimonials or market sizes. Not
legal advice: anything about the DPDP Act below needs a lawyer's review
before anyone relies on it.

## 1. Consumer tools

| Tool | What it does | Cost | What it misses, for our purpose |
|---|---|---|---|
| [Dawarich](https://github.com/Freika/dawarich) | Self-hosted Google Timeline replacement: imports Takeout, OwnTracks and GPX, then shows maps and stats. AGPL. | Self-hosted free. Cloud Lite €59.99/yr, Cloud Pro €17.99/mo or €149.99/yr **[sourced: [dawarich.app/pricing](https://dawarich.app/pricing/)]** | Built to keep and enjoy your history, not to show what a stranger learns from it or to make a safer copy. |
| [Dawarich Timeline Visualizer](https://dawarich.app/tools/timeline-visualizer/) | Free browser viewer for Timeline exports, which auto-detects the newer phone formats. | Free **[sourced]** | A viewer: no inference, no cleaning. |
| [Timeline Visualizer (Jack Cooper)](https://peerlist.io/jackcooper/project/timeline-visualizer) and [google-timeline-visualizer](https://gitcode.com/GitHub_Trending/go/google-timeline-visualizer/tree/main) | Turn a Timeline export into an animated travel video. | Free **[sourced]** | Celebration, not privacy. |
| [MileageWise](https://mileagewise.com/) | Mileage logs for tax, built from Google Timeline imports ([help](https://mileagewise.crunch.help/en/monthly-trips/importing-fixed-trips-from-google-timeline)). | App Store tiers from $69.99/yr to $599.99 lifetime **[sourced: [App Store](https://apps.apple.com/us/app/id6755388626)]**. Sources disagree, and [FitSmallBusiness](https://fitsmallbusiness.com/mileagewise-review/) calls the pricing confusing. | Uses location for business value; privacy isn't its job. |
| [OwnTracks](https://www.androidauthority.com/google-maps-timeline-alternative-3568195) | Self-hosted location logging. | Free **[sourced]** | Logging, not analysis. |
| Google's own Timeline controls ([help](https://support.google.com/maps/answer/6258979)) | Delete by day, stop or range; auto-delete after 3, 18 or 36 months. | Free | Deletes your own copy; doesn't tell you what an exported file reveals, or make a safer copy to share. |

**What we found:** no consumer tool that infers home and work from an export
and then attacks a cleaned copy. Searches for "home inference" or "remove home"
tools for Takeout turned up nothing beyond date-range parsers
([npm](https://www.npmjs.org/package/google-takeout-location-history-parser)).
That is a gap, but also a hint that few people go looking for it.

**Willingness to pay [estimate]:** low. Viewers are free, and the people
who pay (Dawarich Cloud) are paying for hosting and convenience. A one-time
₹199 to ₹499 consumer Pro tier would compete with free tools, and its main
value, peace of mind, is something we've promised never to put behind
payment. See the pricing verdict below.

## 2. Business tools: location privacy, masking, de-identification

| Tool | Fit for location data | Public price |
|---|---|---|
| [HERE Anonymizer](https://www.here.com/platform/anonymizer) | The only location-specific commercial product we found. | "Get started for free", then pay as you grow; no figures **[sourced]** |
| [Tonic.ai](https://www.tonic.ai/pricing) | Test-data masking for databases. Not trajectory-aware. | Free tier, then Enterprise "contact sales" **[sourced]**. Vendr reports a median buyer pays $46,000/yr across 41 purchases **[sourced: [Vendr](https://www.vendr.com/marketplace/tonicai), third-party]** |
| Delphix and similar enterprise masking | General masking. | "$50,000+ a year" appears on aggregator sites only. **Unverified; not used.** |
| Google Cloud Sensitive Data Protection (DLP) | Finds and transforms PII fields, not movement patterns. | Usage-based; aggregators disagree on units **[sourced, unclear]** |
| [Privy by IDfy](https://www.idfy.com/dpdp-compliance-platform) | Indian DPDP governance and data discovery. | Contract pricing; AWS lists data classification at $0.01/GB scanned **[sourced: [AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-pt4o5sn7chvqs)]** |
| [Protecto](https://www.protecto.ai/compliance/dpdp-india/) | PII discovery, tokenisation and masking, India deployment. | Not public **[sourced]** |
| Open source: [ARX](https://slashdot.org/software/data-de-identification/), [geomask](https://pypi.org/project/geomask/0.2.1/), [scikit-mobility](https://pypi.org/project/scikit-mobility/) (has a re-identification risk score) | geomask and scikit-mobility are location-aware, but they're libraries for data scientists. | Free **[sourced]** |
| Indian DPDP consultants | General readiness: notices, consent, rights workflows. | Readiness checks from ₹25,000 ([Legismith](https://legismith.com/dpdp-compliance/)) and ₹49,999 ([dcomply](https://dcomply.in/dpdp-for-startups)). Small-company programmes ₹1.5 to 2 lakh ([TCSA](https://www.tcsa.in/services/consulting/dpdp-compliance-india)). Big 4 engagements ₹15 to 40 lakh ([GRCDesk](https://grcdesk.in/blog/dpdp-compliance-cost-indian-companies)) **[sourced, vendor marketing]** |

**What we found:** general masking tools hide fields such as names and
phone numbers. None we found answers the question location-heavy companies
actually face: *after we mask names, can a person's home still be found from
their trips?* Research says yes. Four random points in time and place were
enough to single out 95% of 1.5 million people
([de Montjoye et al., 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3607247))
**[sourced]**. The tools that measure this risk are academic
([scikit-mobility](https://arxiv.org/pdf/1907.07062), PRUDEnce).

## 3. India's DPDP Act: what starts on 13 May 2027

- **Rules notified:** PIB says 14 November 2025
  ([PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014&reg=3&lang=2)).
  A later PIB release says 13 November
  ([PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2198217&reg=48&lang=2)).
  Both describe an 18-month phased compliance period **[sourced, official]**.
- **Phases** (law-firm and compliance commentary, not yet checked against the Gazette text G.S.R. 846(E)):
  - The Data Protection Board's provisions started on notification.
  - Consent Managers follow in November 2026.
  - **The main duties of Data Fiduciaries start on 13 May 2027:** notices,
    reasonable security safeguards, breach intimation, the rights of the
    people whose data it is, retention and erasure, children's data, and
    extra duties for Significant Data Fiduciaries
    ([TCSA](https://www.tcsa.in/resources/dpdp-rules-2025-implementation-roadmap),
    [Taxmann](https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/),
    [KPMG](https://assets.kpmg.com/content/dam/kpmgsites/in/pdf/2025/12/dpdp-act-and-rules-compliance-roadmap.pdf.coredownload.pdf))
    **[sourced]**.
  - Commentators say the Board's power to take complaints and impose
    penalties also starts then **[sourced, commentary]**.
- **Penalties (Schedule to the Act):**
  - Up to ₹250 crore for failing to take reasonable security safeguards.
  - Up to ₹200 crore for failing to notify a breach.
  - Up to ₹50 crore for other breaches.

  These are ceilings, not fixed fines
  ([DPDPA Schedule](https://dpdpa.com/theschedule.html),
  [EY](https://www.ey.com/content/dam/ey-unified-site/ey-com/en-in/pdf/2025/11/ey-india-dpdp-act-2023-and-rules-2025-pov.pdf))
  **[sourced]**.
- **Who it affects:** any organisation processing digital personal data in
  India. There is no automatic small-business exemption, though the government
  may exempt classes such as startups for up to five years
  ([KS&K](https://ksandk.com/data-protection-and-data-privacy/dpdp-compliance-for-startups-msmes/),
  [YourStory](https://yourstory.com/2025/11/with-data-protection-rules-notified-startups-need-to-prepare-for-a-pivotal-transition))
  **[sourced]**. Significant Data Fiduciaries must appoint an India-based Data
  Protection Officer and run yearly audits and impact assessments. Which
  companies count as SDFs is to be notified separately
  ([SFLC.in](https://sflc.in/dpdp-rules-2025-significant-data-fiduciaries-and-data-transfers/))
  **[sourced]**.
- **Location data specifically:** the Act doesn't single out location data.
  Precise location is still personal data. Vendor summaries say the Rules name
  masking and obfuscation among security safeguards
  ([Protecto](https://www.protecto.ai/compliance/dpdp-india/)), **[sourced, vendor; verify in the Gazette]**.
- **A real Indian example:** in 2021, data from about 18 crore Domino's India
  orders, including customers' GPS locations next to their phone numbers, was
  exposed ([Inc42](https://inc42.com/buzz/dominos-india-data-leak-of-18-cr-orders-resurfaces-customer-location-mobile-numbers-exposed),
  [Have I Been Pwned](https://haveibeenpwned.com/breach/DominosIndia)) **[sourced, press reports]**.

**What whereleak must not say:** that it makes anyone "DPDP compliant". It
can give evidence for a company's own security and minimisation work, which
their lawyer then judges.

## 4. Who would pay, who signs off, what they do today

All of this section is **[estimate]**, from the sources above and from how
Indian startups usually buy. Nothing here comes from interviews yet.

| | |
|---|---|
| **Who** | Indian companies that store users' trips or live location: delivery, quick commerce, cab and bike taxi, field-staff and attendance apps, fitness, dating, logistics and fleet. |
| **Who signs off** | At a startup: the CTO or a founder. At larger firms: the DPO or CISO, with legal. A ₹15,000 to ₹50,000 one-time check is small enough for a CTO to approve directly. |
| **What they do today** | Hash or drop names and phone numbers, keep raw trips for analytics, share masked trips with vendors and analysts, and buy a general DPDP readiness package from a consultant. Few measure whether a masked trip still points to a home. |
| **Why they'd buy now** | Main DPDP duties start on 13 May 2027, about 4.5 months away. Security safeguards carry the highest penalty ceiling. A specific, demonstrable finding ("42% of homes in your analytics export can be found") is easy to take to a board. |
| **Why they might say no** | "Our data never leaves our systems." "Masking names is enough." Consent management comes first. Budget already went to a general DPDP consultant. They won't send real user data to a new, small vendor. (Answer: the CLI runs on their own machines, so the data never comes to us.) And they may fear what the report would show. |

## 5. Pricing: what the research changes

| Tier | Starting guess | Verdict |
|---|---|---|
| Free | Full personal report, safer copy, map, CLI for one file | **Keep.** Basic safety stays free. |
| Pro, one-time | ₹199 to ₹499 | **Hold.** Viewers are free, and the core value is already free by our own rule. Ship later only if people ask for multi-file comparison or a PDF. Not on the pricing page as buyable yet. |
| One-time check for startups | ₹15,000 to ₹50,000 | **Lead with this.** It sits below general DPDP readiness packages (from ₹25,000 to ₹2 lakh, sourced), and no tool we found does this specific test. Launch price **₹15,000** for the first five companies, then ₹25,000 to ₹50,000 depending on data size **[estimate]**. |
| Business, monthly | ₹5,000 to ₹20,000 | **Keep the range, build later.** It's far below enterprise masking tools, where Vendr's median for Tonic is $46,000/yr, but no subscription should be built until one-time checks sell. |

**Paid features that run only in the browser could be bypassed** (the brief
asked for this to be said plainly). Anything that runs entirely in the page,
such as a future multi-file comparison or PDF export, can be unlocked by a
determined user who edits the page's code, because there is no server to
check payment. That's acceptable for a ₹199 convenience. The hosted API's
leak tests and reports check payment on the server. The CLI and the GitHub
Action run on the company's own machines and are free, so there is nothing
there to bypass.

## 6. Verdict

**Worth charging companies for. Not worth charging individuals.** The
consumer side is crowded with free viewers. The business side has a clear,
time-bound reason to buy (DPDP duties from 13 May 2027), a published body of
research showing the risk is real, and no product we found that measures it.
The weak points are trust and urgency: they must believe a small new vendor,
and they must see location as their problem rather than as "just analytics".

**The cheapest test, in two weeks [estimate]:**

1. **Days 1 and 2:** publish the site with the `/business` page and the "Book a check" form. Make one sample leak report from the invented 20-person CSV.
2. **Days 3 to 10:** write to 30 Indian companies from the target list (CTO, founder or DPO), with the sample report and one line each: "We can show, on your own machines, what share of your users' homes can be found in your masked location data."
3. **Days 11 to 14:** count replies, calls and bookings.
4. **Pass mark:** at least 5 replies, 3 calls and 1 paid check at ₹15,000. Below that, change the message or the segment before writing any Phase 4 code.

**Cost:** about ₹1,000 for a domain, plus time **[estimate]**.
