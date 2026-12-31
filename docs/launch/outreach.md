# Outreach: 10 kinds of startup, one email each

For the two-week test in [market.md](../market.md#6-verdict): write to 30
companies, and count replies, calls and paid checks. **Pass mark:** at
least 5 replies, 3 calls and 1 paid check at ₹15,000.

This file names **kinds** of company, not real ones. It has no invented
contacts or customers. Pick the real companies and people yourself, and
replace every placeholder in square brackets before sending.

## Rules for every email

- **Send each one by hand,** to one person, about their own company. No
  bulk lists, and no scraped or bought addresses.
- **Honour every "no" straight away,** and keep the last line offering an easy
  way out.
- **Never claim to have looked at their data.** We haven't, and we
  can't. The numbers are from our invented sample.
- **Never say** "anonymous", "compliant", "certified" or "guaranteed".
  Keep the not-legal-advice line.
- **Attach or link the sample report**, `docs/launch/sample-report.html`,
  made from invented data only. Remake it with
  `pnpm --filter @whereleak/api report:sample`.
- **Before the first send:** the Book page needs a real contact address
  (`VITE_CONTACT_EMAIL`), and the site must be hosted, so
  `[booking link]` works.

Placeholders: `[First name]`, `[Company]`, `[Your name]`,
`[booking link]`, `[sample report link]`, `[repo link]`.

The numbers used below, all **measured on invented data**:

- On the 20-user sample, 16 of 20 homes were found with names already
  removed.
- After whereleak's own default cleaning, typically 2 of 20 were still
  found within 150 m (the median of 50 runs; from 0 to 8 across them).

**Sourced:** the DPDP Act's main duties for Data Fiduciaries start on
13 May 2027 (see market.md).

---

## 1. Food delivery

- **Write to:** the CTO, the head of data, or the DPO if there is one.
- **Why they'd care:** every order ends at a customer's door, so masked
  order data still points at homes. Order data is shared with analysts,
  restaurants and ad partners.
- **Likely objection:** "We hash phone numbers." **Answer:** the address
  pattern survives hashing. That's exactly what the test measures.

> **Subject:** Can your masked order data still find customers' homes?
>
> Hi [First name],
>
> Most delivery teams hash names and phone numbers before order data goes
> to analysts or partners. The drop-off points still cluster at homes.
>
> I built whereleak, an open-source tool that measures this. On an invented
> 20-customer file, 16 of 20 homes could be found with names already
> removed. Even after our own masking, about 2 still could. Sample report,
> invented data only: [sample report link]
>
> The tool runs on your own machines, free, so your data never comes to us. If
> you'd like a written check before the DPDP duties start in May 2027, a
> one-time check is ₹15,000 for the first five companies: [booking link]
>
> It's a measurement, not legal advice.
>
> [Your name]
>
> If this isn't for you, reply "no" and I won't write again.

## 2. Quick commerce

- **Write to:** the CTO or the head of data platform.
- **Why they'd care:** 10-minute delivery means very precise drop
  locations, repeated many times a week by the same customer.
- **Likely objection:** "Location stays internal." **Answer:** then the
  free CLI can test the internal tables where they sit.

> **Subject:** Repeat drop-offs and home addresses in [Company]'s data
>
> Hi [First name],
>
> Quick-commerce orders repeat to the same doorstep several times a week, so
> even masked order data can point straight at a customer's home.
>
> whereleak is an open-source tool that measures how often that happens. It
> runs on your own machines with one command:
> `whereleak leaktest masked.csv --original raw.csv --fail-above 5`
>
> On invented data, 16 of 20 homes were findable with names removed; sample
> report here: [sample report link]. The CLI and GitHub Action are free. If
> you'd like us to run a written one-time check with you, it's ₹15,000
> for the first five companies: [booking link]
>
> Not legal advice: it gives evidence for your own security work.
>
> [Your name]
>
> Reply "no" and I won't follow up.

## 3. Cab and bike taxi

- **Write to:** the CTO, CISO or DPO.
- **Why they'd care:** trips start and end at home and work, for riders and
  for drivers. Both groups are at risk.
- **Likely objection:** "Our trips are already aggregated." **Answer:**
  great. The test shows whether that aggregation actually hides homes.

> **Subject:** Do [Company]'s masked trips still start at riders' homes?
>
> Hi [First name],
>
> Ride data has a known weakness: a person's trips start and end at the same
> two places, home and work. Removing names doesn't change that.
>
> whereleak measures it. Six known attacks try to find each person's home in
> your masked trips, and you get a share of users, never a map of them. On an
> invented 20-user file, 16 of 20 homes were found before masking, and 1 to
> 5 after our own default masking. Sample report (invented data):
> [sample report link]
>
> It runs free on your machines or in CI. A written one-time check is
> ₹15,000 for the first five companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't write again.

## 4. Field-staff and attendance apps

- **Write to:** the founder or CTO.
- **Why they'd care:** their customers' employees are tracked during work,
  and often on the way to and from it. Employers ask hard questions about
  what the app keeps.
- **Likely objection:** "We only track during shifts." **Answer:** shift
  start and end points are often home. Worth measuring.

> **Subject:** A question your customers' employees might ask
>
> Hi [First name],
>
> Attendance and field-force apps record where staff start and end their
> day, and that's often home. If your customers' HR teams ever ask, "Can
> this data show where our people live?", it helps to have measured it.
>
> I built whereleak, an open-source tool that answers that question for a
> file of many users. It runs on your machines and reports shares, not
> coordinates. On invented data, 16 of 20 homes could be found with names
> removed: [sample report link]
>
> Free to run yourself. A written one-time check, which you can show your
> customers, is ₹15,000 for the first five companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't follow up.

## 5. Fitness and running apps

- **Write to:** the CTO or the head of product.
- **Why they'd care:** runs and rides start at the front door, and the
  circle that hides it can give itself away.
- **Likely objection:** "Users set privacy zones." **Answer:** privacy
  zones are exactly what the hole-edge and rim attacks test.

> **Subject:** Do privacy zones in [Company] actually hide homes?
>
> Hi [First name],
>
> Fitness apps hide a circle around home, but a circle can give itself away:
> tracks stop at its edge from many directions, and lines extended past the
> edge meet in the middle.
>
> whereleak tests exactly that. It runs six attacks, including those two, on
> a masked file of many users and reports what share of homes are still
> found. Even our own masking usually left 2 of 20 invented homes findable.
> Sample report: [sample report link]
>
> It's open source and free to run on your machines. A written one-time
> check is ₹15,000 for the first five companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't write again.

## 6. Dating apps

- **Write to:** the CTO, or trust and safety.
- **Why they'd care:** distance features and location logs carry real
  safety risk for users, beyond data protection.
- **Likely objection:** "We only show rounded distance." **Answer:** the
  test is for stored location logs, not the distance shown on screen.

> **Subject:** Stored location logs and user safety at [Company]
>
> Hi [First name],
>
> For a dating app, a user's home showing up in a location log is a safety
> problem, not only a privacy one. Logs kept for analytics or fraud checks
> often keep more than the app ever shows.
>
> whereleak is an open-source tool that measures how often homes can still
> be found in a masked location file. It runs on your own machines and
> reports shares only. On invented data, 16 of 20 homes were found with
> names removed: [sample report link]
>
> Free to run. A written one-time check is ₹15,000 for the first five
> companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't follow up.

## 7. Logistics and fleet tracking

- **Write to:** the CTO or the head of platform.
- **Why they'd care:** drivers' vehicles are often parked at home
  overnight, so fleet data is personal data about drivers.
- **Likely objection:** "It's vehicle data, not personal data."
  **Answer:** it becomes personal when the vehicle sleeps at a driver's
  home. The test shows how often that happens.

> **Subject:** Where [Company]'s vehicles spend the night
>
> Hi [First name],
>
> Fleet data looks like vehicle data, until a vehicle parks at the driver's
> home every night. Then the overnight stops show where each driver lives.
>
> whereleak measures this across a whole file. It finds each likely home in
> the raw data, then tries six ways to find it again in your masked copy.
> You get shares, never coordinates. Sample report from invented data:
> [sample report link]
>
> It runs free on your machines and in CI. A written one-time check is
> ₹15,000 for the first five companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't write again.

## 8. Bike and scooter rental

- **Write to:** the CTO or the founder.
- **Why they'd care:** dockless rides often begin and end near home,
  and ride data is shared with city partners.
- **Likely objection:** "We share only aggregate data with cities."
  **Answer:** then test the aggregate before it's shared. The CLI reads
  any CSV of user, time and place.

> **Subject:** Ride data you share with partners
>
> Hi [First name],
>
> Rental rides often start and end near the rider's home, and ride data
> regularly goes to city partners and researchers. Removing rider IDs
> doesn't stop repeated trips from pointing home.
>
> whereleak is an open-source tool that measures how many homes can still be
> found in a masked ride file, before it leaves your hands. On invented data,
> even our own masking usually left 2 of 20 homes findable:
> [sample report link]
>
> Free to run yourself. A written one-time check is ₹15,000 for the first
> five companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't follow up.

## 9. Home-services marketplaces

- **Write to:** the CTO or the head of data.
- **Why they'd care:** every booking is at a customer's home, and service
  professionals' own start points are recorded too.
- **Likely objection:** "We need the address to do the job." **Answer:**
  yes, for the job. The question is the copies made for analytics and
  partners afterwards.

> **Subject:** Customer homes in [Company]'s analytics copies
>
> Hi [First name],
>
> A home-services booking needs the customer's address, no question. The risk
> is in the copies: analytics tables, partner exports and test data, where
> names are removed but locations stay.
>
> whereleak measures how many customers' homes can still be found in those
> masked copies. It runs on your own machines and reports shares only.
> Sample report (invented data): [sample report link]
>
> Free to run. A written one-time check is ₹15,000 for the first five
> companies: [booking link]
>
> Not legal advice.
>
> [Your name]
>
> Reply "no" and I won't write again.

## 10. School-bus and child-safety tracking

- **Write to:** the founder or CTO.
- **Why they'd care:** stops are near children's homes. Children's data has
  extra duties under the DPDP Act (sourced in market.md), and parents and
  schools ask hard questions.
- **Likely objection:** "Stops are shared, not individual." **Answer:**
  often a stop serves one or two homes. The test shows how often a stop
  points to one.
- **Tone:** factual, not alarming. Don't imply they've done anything wrong.

> **Subject:** Bus-stop data and children's homes
>
> Hi [First name],
>
> School-transport apps record pick-up and drop-off points, and many of those
> are a child's front door. Parents and schools increasingly ask what a
> location log could reveal.
>
> whereleak is an open-source tool that measures how often homes can be found
> in a masked location file, using shares only and never coordinates. It
> runs on your own machines, so no data leaves your systems. Sample report
> from invented data: [sample report link]
>
> Free to run yourself. A written one-time check is ₹15,000 for the first
> five companies: [booking link]
>
> Not legal advice. Children's data has its own duties under the DPDP Act,
> which a lawyer should review with you.
>
> [Your name]
>
> Reply "no" and I won't follow up.

---

## Tracking

Keep this sheet outside the repo; it will hold real names.

| Company | Kind | Person and role | Sent | Reply | Call | Paid |
|---|---|---|---|---|---|---|
| | | | | | | |
