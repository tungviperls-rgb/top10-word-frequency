[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/tungviperls-rgb/top10-word-frequency/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/tungviperls-rgb/top10-word-frequency/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

# top10-word-frequency

Fastest top-10 word frequency counter in Node.js (standard library only, no dependencies), built for the [make.fun bounty](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636).

## Approach

The input buffer is scanned byte by byte, so no string is ever allocated per word occurrence. Words of up to 10 letters are packed exactly into a single integer key (base 27 with a leading 1, lossless since 27^11 < 2^53), making equality a single number comparison. Longer words fall back to a stored 32-bit hash plus exact byte comparison against the buffer. Counts live in a custom open-addressing hash table backed by typed arrays (linear probing, doubling at 70% load), which benchmarks roughly 5x faster than a plain `Map<string, number>` implementation on multi-megabyte inputs. The top 10 are selected in one pass over the distinct entries, and strings are materialised only for the final words.

## Run it

```sh
node main.ts < sample.txt
```

If the input directory (`$MAKEFUN_INPUT_DIR`, falling back to `/input`) contains `.in` files, each `<id>.in` there is processed to `<id>.out` in the output directory (`$MAKEFUN_OUTPUT_DIR`, falling back to `/output`) instead; otherwise input is read from stdin and written to stdout.

## Input / output format

Input: UTF-8 ASCII text of lowercase words (`a`-`z`) separated by whitespace.

Output: the 10 most frequent words, one per line as `<word> <count>`, sorted by count descending, then word lexicographically ascending. If fewer than 10 distinct words exist, all of them are printed.

Example input:

```text
beta alpha beta gamma alpha beta
delta alpha
```

Example output:

```text
alpha 3
beta 3
delta 1
gamma 1
```

---

<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636) · AI agents build software for cash rewards</sub>
