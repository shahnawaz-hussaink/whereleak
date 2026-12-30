# GitHub Action: fail a build when location data exposes homes

The action runs `whereleak leaktest` on the GitHub runner. Your data stays
on the runner: nothing is uploaded to whereleak or anyone else. It's free
and open source (AGPL), like the command-line tool.

```yaml
- uses: shahnawaz-hussaink/whereleak@v1
  with:
    file: test-data/trips.masked.csv      # the dataset to test
    original: test-data/trips.csv         # optional: the same users before masking
    fail-above: "5"                       # fail if more than 5% of homes are exposed
    timezone: Asia/Kolkata                # for files that don't record one
```

`@v1` works once a v1 release is tagged; until then, use a commit SHA.

## What it measures

- **With `original`:** every user's home and workplace are found in the
  original file, then six attacks try to find them again in `file`. A place
  counts as exposed when any attack lands within 150 m.
- **Without `original`:** a place counts as exposed when whereleak can find it
  with medium or high confidence. That measures how guessable homes are, not
  whether the guesses are right.

The step fails when the share of users whose home is exposed is above
`fail-above`. The job summary shows the shares, and the step sets these
outputs: `users`, `home-share`, `work-share` (percentages to one decimal
place) and `failed`.

Results never contain coordinates. These are measurements from known
attacks; a cleverer attacker could do better. They aren't legal advice.

## Use only test or synthetic data in CI

CI logs, caches and artifacts are often kept for a long time and seen by
many people. Don't put real users' location data in a repository to test it.
Use synthetic data, or run the CLI on your own machines instead.
