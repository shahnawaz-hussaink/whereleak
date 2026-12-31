# Launch kit

Everything for telling people about whereleak, in one place.

| File | What it is |
|---|---|
| [pitch.md](pitch.md) | Six slides in [Marp](https://marp.app/) markdown: problem, proof, product, who pays, pricing, the ask. Make a PDF with `npx @marp-team/marp-cli docs/launch/pitch.md --pdf`. |
| [demo-script.md](demo-script.md) | A 3-minute demo, using only invented data, with timings and lines to say. |
| [linkedin-post.md](linkedin-post.md) | The launch post, a short version, and a checklist before posting. |
| [outreach.md](outreach.md) | Ten kinds of startup that keep location data, with one email each and the rules for sending. |
| [sample-report.html](sample-report.html) | The audit report the API makes, from the invented 20-user file. Remake it with `pnpm --filter @whereleak/api report:sample`. |
| [../demo.gif](../demo.gif) | The README GIF, recorded from the invented person. |

## Rules that apply to all of it

- **Every number is measured or sourced.** Measured numbers come from our
  own runs on invented data, and say so. Sourced numbers link to
  [market.md](../market.md). Guesses are marked as estimates.
- **Invented data only.** Never a real person's file, including your own, on
  a slide, in a recording or in an email.
- **Never say** "anonymous", "compliant", "certified" or "guaranteed". The
  output is a *safer* copy.
- **Not legal advice.** whereleak gives evidence for a company's own
  security work. Anyone using it for compliance should have a lawyer review
  their process.

## Before anything goes out

- [ ] The site is hosted, and the repo is public.
- [ ] `VITE_CONTACT_EMAIL` is set, so the Book page works.
- [ ] Razorpay is still in test mode, or live keys have been approved.
- [ ] The numbers match a fresh `pnpm accuracy` and leak-test run.
