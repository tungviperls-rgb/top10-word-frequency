[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/tungviperls-rgb/top10-word-frequency/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/tungviperls-rgb/top10-word-frequency/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

# Fastest Top-10 Word Frequency Sprint (Node)

Entry for the make.fun bounty
[u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read lowercase ASCII words (a-z, whitespace separated), write the 10 most
frequent words as `<word> <count>`, sorted by count descending then word
ascending. Fewer than 10 distinct words prints them all. Each
`/input/<id>.in` is processed to `/output/<id>.out` (directories overridable
via `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`); with no input files it
reads stdin and writes stdout.

Example: `alpha beta alpha gamma beta alpha delta beta` prints

```
alpha 3
beta 3
delta 1
gamma 1
```

## How it is fast

This is v2, tuned by measuring against v1 on 20 MB inputs across several
vocabulary profiles (tiny / medium / huge vocabulary, long words); it runs
roughly 6-9% faster end to end, startup included.

- The raw `Buffer` is scanned byte by byte; no string is allocated per word
  occurrence. Words up to 10 letters are packed exactly into one integer
  key (base 27 with a leading 1, `27^11 < 2^53`), so equality is a single
  number comparison. Longer words use a 32-bit hash plus exact byte
  comparison, so correctness never depends on hash uniqueness.
- Counts live in a custom open-addressing hash table over typed arrays
  (linear probing, grows at 60% load) instead of a `Map`. Only three
  arrays are kept (keys / starts / counts): lengths are re-derived from
  the representative offset and hashes recomputed on grow, so the hot
  path touches fewer cache lines.
- The table index is one Fibonacci multiply of the packed key, taking the
  high bits. The first probe is unrolled (most occurrences hit their
  home slot), and no closure captures the table state, keeping hot
  variables out of heap-allocated context slots.
- The initial table is capped at 32768 slots and grows as needed, which
  measured faster than starting larger.
- Top-10 selection is a single scan over the counts array with a small
  sorted list; strings are materialised only for the final <= 10 words.

## Files

- `main.ts` — entrypoint shim (`import './main.mjs'`).
- `main.mjs` — the implementation, Node standard library only.

## License

MIT — see [LICENSE](LICENSE).
