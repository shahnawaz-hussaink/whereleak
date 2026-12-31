# LinkedIn post

For the launch. About 230 words, inside LinkedIn's limit, with the important
part before the "…see more" cut. Attach `docs/demo.gif` (it shows only the
invented person). Replace the placeholders in square brackets before posting.

Before posting, check:

- The repo is public and the link works.
- The numbers still match a fresh `pnpm accuracy` and leak-test run.
- Nothing says "anonymous", "compliant" or "certified".
- The site is hosted and the Book page has a real contact address
  (`VITE_CONTACT_EMAIL`), since the post says companies can book a check.

---

Removing names from location data doesn't hide where people live.

I built a small open-source tool to show it. It's called whereleak.

Drop in your Google Maps Timeline export. It shows what a stranger could work out: your likely home, your workplace, your routine. Then it makes a safer copy, attacks that copy six ways, and tells you plainly what still leaks. Your file never leaves your browser; an automated test fails if any request carries it.

For companies, one command checks a masked trips file:

→ On an invented 20-user file, 16 of 20 homes could be found with names already removed.
→ After the tool's own default cleaning, typically 2 of 20 homes were still found within 150 m, and up to 8 in an unlucky run (50 runs).

Even my own cleaning leaks. That's the point: measure it, don't assume it.

Honest limits:
• All results so far are on invented people. Invented data is tidier than real life, so real-world accuracy is unknown until people test their own files.
• "Safer" never means "anonymous".
• It isn't legal advice and doesn't make anyone DPDP compliant. It gives evidence for your own security work, which a lawyer should judge.

Free for individuals. Free on your own machines (CLI and GitHub Action). Companies can book a hosted check.

If your company stores trips or live location, I'd like your toughest objection in the comments.

[repo link]

#privacy #opensource #DPDP

---

## Shorter version (for a comment or a repost, about 60 words)

Removing names from trip data doesn't hide where people live. On an invented
20-user file, 16 of 20 homes could be found with names already gone. whereleak
measures that, in your browser for your own file, or on your machines for a
company's masked data. Results are from invented data; not legal advice.
[repo link]
