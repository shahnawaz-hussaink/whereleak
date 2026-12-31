# Demo script: about 3 minutes

For a live demo, a screen recording or a call. It uses only invented data:
the invented person on the web app's first screen, and the invented 20-user
company file. **Never demo with a real person's file, including your own.**
A real file on screen shows a real home.

## Before you start

```
pnpm install
pnpm build
pnpm --filter @whereleak/web preview      # the site, at the address it prints
```

- Light theme, browser zoom at 100%, window about 1280 × 800.
- A terminal in the repo folder, font large enough to read on a call.
- Run the commands in part 2 once beforehand, so nothing is being built live.
- The cleaning moves each removed area at random, so the safer copy's results
  change from run to run. Read out what's on screen, not the numbers below.

## Part 1: a person's own file (0:00 to 1:50)

| Time | Do | Say |
|---|---|---|
| 0:00 | Open the site. Point at the yellow box. | "This is an invented person, not a real one. Every place in their file is a public landmark. On your own device you'd drop in your Google Timeline export just below." |
| 0:15 | Scroll to **What a stranger could work out about this invented person**. | "Fifty-seven days of location history. Every finding starts hidden under a black bar, because some of these are hard to read about yourself." |
| 0:30 | Click **Tap to reveal: Likely home**. | "A guess, with reasons and a confidence level. It says they probably live within about 91 metres of this spot. It found it because this is where night-time is spent." |
| 0:50 | Scroll to **From a whole city to one spot**. Click **Play it**. Let all four steps run. | "Here's how anyone could do it, without special skills. Every point covers a whole city. Keep only the night: a few kilometres. Find the busiest 300-metre circle. Its middle is 8 metres from the home the report found." |
| 1:15 | Scroll to **How few points give it away?** Move the slider down to 10 points (arrow keys work). Read the share in the yellow line. | "You don't need the whole history. Give a stranger only ten random points and a crude guess still lands on the home in" (read the share, 64% in one test run) "of tries." |
| 1:30 | Scroll to **Make a safer copy**. Leave the defaults. Click **Make the safer copy**. | "Now fix it. It cuts a hole around home and work, moves each hole's centre at random so the gap doesn't point at the house, and strips Google's own labels." |
| 1:40 | Point at the home and workplace results, then **Attack replay**. | "Then it attacks its own output six ways and tells you plainly what still leaks. Notice it says safer, not anonymous. It never claims more than it measured." |

**Privacy line, if asked:** "The file never leaves the browser. The page is
built so it can't make outside connections, and there's an automated test
that fails if any request carries the file."

## Part 2: a company's file (1:50 to 2:45)

| Time | Do | Say |
|---|---|---|
| 1:50 | Run the first command below. | "Companies have the same problem, times a million. This is an invented company export: 20 users, trips with names already removed." |
| 2:00 | Point at the **Homes** line. | "Sixteen of twenty homes can be found with medium or high confidence. Removing the names didn't protect them." |
| 2:10 | Run the second and third commands. | "Now mask it with whereleak's own default cleaning, and attack the masked copy against the original." |
| 2:25 | Point at the result and the **FAILED** line. | "Even after our own cleaning, a few homes are still found within 150 metres, and more are narrowed to a few streets. With a limit of 5%, this fails, so a CI build would stop here. The same check runs as a free GitHub Action." |

```
node packages/cli/dist/cli.js leaktest packages/sample/fixtures/sample-company-20-users.csv

node packages/cli/dist/cli.js clean packages/sample/fixtures/sample-company-20-users.csv -o masked.csv --force

node packages/cli/dist/cli.js leaktest masked.csv --original packages/sample/fixtures/sample-company-20-users.csv --fail-above 5
```

What to expect (measured on the invented sample): the first command finds 16
of 20 homes and 14 of 20 workplaces. Across 50 cleaning runs, the third
found 2 of 20 homes within 150 m in a typical run, and anywhere from 0 to 8.
In about one run in four it finds 0 or 1 (5% or less), and the check passes
instead of failing. If that happens, say so: the random holes did their job
this time, which is why one run proves little. Then run the clean again.

Delete `masked.csv` afterwards.

## Part 3: close (2:45 to 3:00)

> "It's free for people, and always will be. The command line and the GitHub
> Action are free for companies, on their own machines. Companies pay for a
> hosted check and report. These numbers come from invented data, which is
> tidier than real life, so the real test is your own export. And it isn't
> legal advice: it gives you evidence for your own security work, which your
> lawyer then judges."

## Questions you'll get

- **"Is the output anonymous?"** No, and the tool never says it is. It's a
  safer copy, with what still leaks measured and shown.
- **"Does it make us DPDP compliant?"** No. It measures one risk. Have a
  lawyer review anything about compliance.
- **"Do we have to send you our data?"** No. The CLI and the Action run on
  your machines. The hosted API is optional; it keeps uploads in memory and
  stores only totals.
- **"How accurate is it?"** On 240 invented people it found home and work
  within 150 m every time. Real files are messier, and the real accuracy is
  unknown until people test their own data.
