// Fastest Top-10 Word Frequency Sprint (v2)
//
// Reads lowercase ASCII words (a-z, whitespace separated) and writes the
// 10 most frequent words as "<word> <count>", sorted by count descending
// then word ascending. If $MAKEFUN_INPUT_DIR (default /input) holds .in
// files, each <id>.in is processed to $MAKEFUN_OUTPUT_DIR/<id>.out
// (default /output); otherwise stdin -> stdout.
//
// Speed strategy (least CPU on huge streams), measured against v1:
//  - Scan the raw Buffer byte by byte; never allocate a string per word
//    occurrence. Words of up to 10 letters are packed exactly into one
//    integer key (base 27 with a leading 1, so 27^11 < 2^53 and the
//    packing is lossless and unique per word). Equality is then a single
//    number comparison. Longer words fall back to a stored 32-bit hash
//    plus exact byte comparison, so correctness never depends on hash
//    uniqueness.
//  - Counts live in a custom open-addressing hash table backed by typed
//    arrays (linear probing, grows at 60% load), avoiding Map overhead.
//    Only three arrays are kept (keys / starts / counts): word lengths
//    are re-derived by scanning from the representative offset, and slot
//    hashes are recomputed during a grow, so the hot path touches fewer
//    cache lines than a design that stores hashes and lengths per slot.
//  - The table index is one Fibonacci multiply of the packed key's low
//    32 bits (which already depend on every letter through the base-27
//    packing), taking the high bits as the index. No closure captures
//    the table state -- the grow/rehash code is inlined at its single
//    call site -- so every hot variable stays in a register/stack slot.
//  - The first probe is unrolled: most occurrences hit their word's home
//    slot, and that path is one array read, one compare, one increment.
//  - The initial table is capped at 32768 slots (growing as needed),
//    which measured faster than starting larger: less zeroing, a
//    shorter final scan, and better cache residency while the distinct
//    count is still unknown.
//  - Top-10 selection scans the counts array once, keeping a small
//    sorted list; almost every entry is rejected by one count comparison
//    against the current 10th place. Strings are materialised only for
//    the final <= 10 words.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';

function solve(buf) {
  const n = buf.length;
  if (n === 0) return '';

  // Initial table size: grows with input but capped, since distinct-word
  // count is unknown; doubling rehashes are amortised cheap.
  let cap = 1024;
  let shift = 22; // 32 - log2(1024); decremented wherever cap doubles
  while (cap < 32768 && cap * 32 < n) { cap <<= 1; shift--; }
  let mask = cap - 1;
  let keys = new Float64Array(cap); // packed key > 0, -1 = long word, 0 = empty
  let starts = new Uint32Array(cap); // representative offset in buf
  let counts = new Uint32Array(cap);
  let distinct = 0;
  let growAt = cap * 0.6;

  let i = 0;
  while (i < n) {
    let b = buf[i];
    if (b <= 32) { i++; continue; } // separators are all <= 32
    const start = i;
    let key = 1;
    do {
      key = key * 27 + (b - 96); // 'a' -> 1 .. 'z' -> 26
      i++;
    } while (i < n && (b = buf[i]) > 32);
    const len = i - start;

    let h, slotKey;
    if (len <= 10) {
      slotKey = key;
      h = Math.imul(key | 0, 2654435761);
    } else {
      slotKey = -1;
      h = 0x811c9dc5;
      for (let j = start; j < i; j++) h = Math.imul(h ^ buf[j], 0x01000193);
    }

    let idx = h >>> shift;
    // Fast path: home-slot hit (the common case once a word is known).
    if (len <= 10 && keys[idx] === slotKey) { counts[idx]++; continue; }
    for (;;) {
      const k = keys[idx];
      if (k === 0) {
        keys[idx] = slotKey;
        starts[idx] = start;
        counts[idx] = 1;
        if (++distinct > growAt) {
          // Inline grow: rehash into a table twice the size, recomputing
          // each slot's hash from its key (or its bytes, for long words).
          const oldKeys = keys, oldStarts = starts, oldCounts = counts, oldCap = cap;
          cap <<= 1; mask = cap - 1; shift--; growAt = cap * 0.6;
          keys = new Float64Array(cap);
          starts = new Uint32Array(cap);
          counts = new Uint32Array(cap);
          for (let s = 0; s < oldCap; s++) {
            const ok = oldKeys[s];
            if (ok === 0) continue;
            let oh;
            if (ok > 0) {
              oh = Math.imul(ok | 0, 2654435761);
            } else {
              oh = 0x811c9dc5;
              let j = oldStarts[s];
              while (j < n && buf[j] > 32) { oh = Math.imul(oh ^ buf[j], 0x01000193); j++; }
            }
            let ni = oh >>> shift;
            while (keys[ni] !== 0) ni = (ni + 1) & mask;
            keys[ni] = ok;
            starts[ni] = oldStarts[s];
            counts[ni] = oldCounts[s];
          }
        }
        break;
      }
      if (k === slotKey) {
        if (len <= 10) { counts[idx]++; break; }
        // Long word: the representative must match byte for byte and
        // have the same length (checked via its following separator).
        const os = starts[idx];
        let j = 0;
        while (j < len && buf[os + j] === buf[start + j]) j++;
        if (j === len && (os + len >= n || buf[os + len] <= 32)) { counts[idx]++; break; }
      }
      idx = (idx + 1) & mask;
    }
  }

  if (distinct === 0) return '';

  // Top 10: small list kept sorted by (count desc, word asc). Once full,
  // a candidate must beat the current 10th entry to be considered.
  const topStart = new Int32Array(10);
  const topLen = new Int32Array(10);
  const topCount = new Uint32Array(10);
  let topSize = 0;

  for (let s = 0; s < cap; s++) {
    const c = counts[s];
    if (c === 0) continue;
    if (topSize === 10 && c < topCount[9]) continue;
    const st = starts[s];
    let ln = 0;
    while (st + ln < n && buf[st + ln] > 32) ln++;
    if (topSize === 10 && c === topCount[9]) {
      // Lexicographic tie-break against the current 10th entry.
      const ws = topStart[9], wl = topLen[9];
      const m = ln < wl ? ln : wl;
      let d = 0;
      for (let j = 0; j < m; j++) { d = buf[st + j] - buf[ws + j]; if (d !== 0) break; }
      if (d > 0 || (d === 0 && ln >= wl)) continue;
    }
    // Insert into the sorted top list (shifting worse entries down).
    let pos = topSize < 10 ? topSize : 9;
    while (pos > 0) {
      const pc = topCount[pos - 1];
      if (pc > c) break;
      if (pc === c) {
        const ps = topStart[pos - 1], pl = topLen[pos - 1];
        const m = ln < pl ? ln : pl;
        let d = 0;
        for (let j = 0; j < m; j++) { d = buf[st + j] - buf[ps + j]; if (d !== 0) break; }
        if (d > 0 || (d === 0 && ln >= pl)) break;
      }
      if (pos < 10) {
        topStart[pos] = topStart[pos - 1];
        topLen[pos] = topLen[pos - 1];
        topCount[pos] = pc;
      }
      pos--;
    }
    topStart[pos] = st;
    topLen[pos] = ln;
    topCount[pos] = c;
    if (topSize < 10) topSize++;
  }

  let out = '';
  for (let t = 0; t < topSize; t++) {
    out += buf.toString('ascii', topStart[t], topStart[t] + topLen[t]) +
           ' ' + topCount[t] + '\n';
  }
  return out;
}

// --- I/O: $MAKEFUN_INPUT_DIR/*.in -> $MAKEFUN_OUTPUT_DIR/*.out (falling
// back to /input and /output), else stdin -> stdout ---
const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
let inputFiles = null;
try {
  inputFiles = readdirSync(inputDir).filter((f) => f.endsWith('.in'));
} catch {
  inputFiles = null;
}

if (inputFiles !== null && inputFiles.length > 0) {
  mkdirSync(outputDir, { recursive: true });
  for (const file of inputFiles) {
    const buf = readFileSync(inputDir + '/' + file);
    writeFileSync(outputDir + '/' + file.slice(0, -3) + '.out', solve(buf));
  }
} else {
  process.stdout.write(solve(readFileSync(0)));
}
