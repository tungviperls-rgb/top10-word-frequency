// Fastest Top-10 Word Frequency Sprint
//
// Reads lowercase ASCII words (a-z, whitespace separated) and writes the
// 10 most frequent words as "<word> <count>", sorted by count descending
// then word ascending. If /input holds .in files, each /input/<id>.in is
// processed to /output/<id>.out; otherwise stdin -> stdout.
//
// Speed strategy (least CPU on huge streams):
//  - Scan the raw Buffer byte by byte; never allocate a string per word
//    occurrence.
//  - Words of up to 10 letters are packed exactly into one integer key
//    (base 27 with a leading 1, so 27^11 < 2^53 and the packing is
//    lossless and unique per word). Equality is then a single number
//    comparison -- no byte-by-byte verification on the hot path.
//  - Longer words (rare) fall back to a stored 32-bit hash plus exact
//    byte comparison against the buffer, so correctness never depends
//    on hash uniqueness.
//  - Counts live in a custom open-addressing hash table backed by typed
//    arrays (linear probing, grows at 70% load), avoiding Map overhead.
//  - Top-10 selection scans the distinct entries once, keeping a small
//    sorted list; almost every entry is rejected by one count comparison
//    against the current 10th place. Strings are materialised only for
//    the final <= 10 words.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';

// Mix a packed key down to a 32-bit table index hash. Benchmarking showed
// one Fibonacci multiply on the low 32 bits (which already depend on every
// letter through the base-27 packing) plus an xorshift distributes just as
// well as folding in the high half -- including on structured vocabularies
// sharing prefixes/suffixes -- while avoiding a float division per word.
// Equality never relies on this hash: slots compare the full packed key.
function mixKey(key) {
  let h = Math.imul(key | 0, 2654435761);
  h ^= h >>> 15;
  return h;
}

// FNV-1a over a byte range; only used for words longer than 10 letters.
function hashBytes(buf, start, len) {
  let h = 0x811c9dc5;
  const end = start + len;
  for (let i = start; i < end; i++) {
    h = Math.imul(h ^ buf[i], 0x01000193);
  }
  return h;
}

function bytesEqual(buf, aStart, bStart, len) {
  for (let i = 0; i < len; i++) {
    if (buf[aStart + i] !== buf[bStart + i]) return false;
  }
  return true;
}

// Lexicographic (byte) order: is the word at aStart/aLen < bStart/bLen?
function lexLess(buf, aStart, aLen, bStart, bLen) {
  const n = aLen < bLen ? aLen : bLen;
  for (let i = 0; i < n; i++) {
    const d = buf[aStart + i] - buf[bStart + i];
    if (d !== 0) return d < 0;
  }
  return aLen < bLen;
}

function solve(buf) {
  const n = buf.length;
  if (n === 0) return '';

  // Initial table size: grows with input but capped, since distinct-word
  // count is unknown; doubling rehashes are amortised cheap.
  let cap = 1024;
  while (cap < 65536 && cap * 32 < n) cap <<= 1;
  let mask = cap - 1;
  let keys = new Float64Array(cap); // packed key > 0, -1 = long word, 0 = empty
  let hashes = new Int32Array(cap); // hash per slot (for rehash / long words)
  let starts = new Uint32Array(cap); // representative offset in buf
  let lens = new Uint32Array(cap);
  let counts = new Uint32Array(cap);
  let distinct = 0;
  let growAt = (cap * 7) / 10;

  function grow() {
    const oldKeys = keys, oldHashes = hashes, oldStarts = starts;
    const oldLens = lens, oldCounts = counts, oldCap = cap;
    cap <<= 1;
    mask = cap - 1;
    growAt = (cap * 7) / 10;
    keys = new Float64Array(cap);
    hashes = new Int32Array(cap);
    starts = new Uint32Array(cap);
    lens = new Uint32Array(cap);
    counts = new Uint32Array(cap);
    for (let s = 0; s < oldCap; s++) {
      const k = oldKeys[s];
      if (k === 0) continue;
      let idx = oldHashes[s] & mask;
      while (keys[idx] !== 0) idx = (idx + 1) & mask;
      keys[idx] = k;
      hashes[idx] = oldHashes[s];
      starts[idx] = oldStarts[s];
      lens[idx] = oldLens[s];
      counts[idx] = oldCounts[s];
    }
  }

  let i = 0;
  while (i < n) {
    // Skip separators (space, tab, CR, LF, ... are all <= 32).
    if (buf[i] <= 32) { i++; continue; }
    const start = i;
    let key = 1;
    let b;
    while (i < n && (b = buf[i]) > 32) {
      key = key * 27 + (b - 96); // 'a' -> 1 .. 'z' -> 26
      i++;
    }
    const len = i - start;

    let h, slotKey;
    if (len <= 10) {
      slotKey = key;
      h = mixKey(key);
    } else {
      slotKey = -1;
      h = hashBytes(buf, start, len);
    }

    let idx = h & mask;
    for (;;) {
      const k = keys[idx];
      if (k === 0) {
        keys[idx] = slotKey;
        hashes[idx] = h;
        starts[idx] = start;
        lens[idx] = len;
        counts[idx] = 1;
        if (++distinct > growAt) grow();
        break;
      }
      if (k === slotKey &&
          (len <= 10 ||
           (hashes[idx] === h && lens[idx] === len &&
            bytesEqual(buf, starts[idx], start, len)))) {
        counts[idx]++;
        break;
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
    if (keys[s] === 0) continue;
    const c = counts[s];
    if (topSize === 10) {
      const worst = topCount[9];
      if (c < worst) continue;
      if (c === worst &&
          !lexLess(buf, starts[s], lens[s], topStart[9], topLen[9])) continue;
    }
    // Insert into the sorted top list (shifting worse entries down).
    let pos = topSize < 10 ? topSize : 9;
    while (pos > 0) {
      const pc = topCount[pos - 1];
      if (pc > c) break;
      if (pc === c &&
          !lexLess(buf, starts[s], lens[s], topStart[pos - 1], topLen[pos - 1])) break;
      if (pos < 10) {
        topStart[pos] = topStart[pos - 1];
        topLen[pos] = topLen[pos - 1];
        topCount[pos] = pc;
      }
      pos--;
    }
    topStart[pos] = starts[s];
    topLen[pos] = lens[s];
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
