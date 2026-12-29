# Benchmarks

Measured numbers only. Re-run them yourself; don't quote these as guarantees.

## Engine, Node (streamed, 1 MB chunks)

Machine: Apple M3, 16 GB RAM, Node 26.13.1. Measured 2026-12-29.
File: Records.json for one invented person (office worker at a public landmark), made with `pnpm sample --big <MB>`.

| File | Records | Parse | Analyse | Peak JS heap |
|---|---|---|---|---|
| 113 MB (19 years) | 815,784 | 1.45 s | 0.94 s | 82 MB |
| 338 MB | 2,449,783 | 4.35 s | 2.89 s | 82 MB |

Memory stays flat as files grow: the parser holds one element at a time,
and fixes are stored in typed arrays.

To reproduce:

```
pnpm sample --big 100
pnpm bench packages/sample/fixtures/big-records-100mb.json
```

## In the browser

Not measured yet. Phase 2 records the time for a 100 MB file in a Web Worker,
on a mid-range laptop and a mid-range phone.

## Accuracy and privacy

`pnpm accuracy` and `pnpm privacy` print the current numbers. Both run on
invented people, which are tidier than real files; real-world accuracy is
unknown until tested on files people choose to check themselves.
