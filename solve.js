// diff-speed: a faster drop-in for makefun-diff 1.0.0.
//
// run(input) returns make.fun's own patch of { old, new } as one JSON string:
// a header line, then hunks of kept/deleted/inserted lines. A text is cut after
// every "\n" (the only separator); a last line with no "\n" is a line too, and
// two lines are equal only when they are the same code units, newline or its
// absence included. The edit script is Myers's greedy search with make.fun's
// tie-break (when a deletion and an insertion reach the same point, the
// deletion's), run on the lines between the common prefix and the common
// suffix, never moving past either text's end and following every run of equal
// lines as far as it goes; the first path to reach both ends is the script.
// The patch shows up to 3 kept lines before and after each run of changes,
// merges runs at most 6 kept lines apart into one hunk, lists a run's
// deletions before its insertions, and writes a line that ends its text with
// no newline with one, followed by a line "%". Identical texts are the header
// line alone.
//
// Speed: lines are interned to small integers (one Map pass, then the search
// compares ints instead of strings), and Myers runs over one small Int32Array
// per depth holding each diagonal's furthest-x value instead of per-step path
// objects; the script is then recovered by walking those rows back from the
// end, applying the same tie-break at every step.

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** A text's lines, each without its "\n" (a last line with no "\n" is a line too). */
function splitLines(text) {
  if (text === '') return [];
  const parts = text.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, part, bare) {
  return bare ? `${op}${part}\n%\n` : `${op}${part}\n`;
}

/**
 * The runs of the edit script of the middle slices, [{ kind, count }] in
 * order, by Myers's greedy search with make.fun's tie-break. A and B are the
 * interned line codes (Int32Array), the slices starting at ao and bo with
 * lengths N and M; both lengths are above zero here.
 */
function myersRuns(A, B, ao, bo, N, M) {
  const a = A.subarray(ao, ao + N);
  const b = B.subarray(bo, bo + M);
  // The trace: one Int32Array per depth, rows[d] holding for each diagonal k
  // (index j = k + d) the old lines consumed after the snake, or -1 when no
  // path of d edits reaches that diagonal. A row is its own small array:
  // keeping the depths apart like this is far faster than one flat array,
  // whose single huge backing store takes a slow path in the search loop.
  const rows = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[x] === b[y]) {
    x++;
    y++;
  }
  const row0 = new Int32Array(1);
  row0[0] = x;
  rows.push(row0);
  let D = -1;
  let kFinal = 0;
  if (x >= N && y >= M) {
    D = 0;
  } else {
    outer: for (let d = 1; ; d++) {
      const prev = rows[d - 1];
      const cur = new Int32Array(2 * d + 1);
      rows.push(cur);
      const lim = 2 * d;
      for (let j = 0, k = -d; j <= lim; j += 2, k += 2) {
        // The two predecessors at depth d - 1: diagonal k - 1 at index j - 2,
        // diagonal k + 1 at index j; out of range means no path there.
        const xDelPrev = j >= 2 ? prev[j - 2] : -1;
        const xInsPrev = j <= lim - 2 ? prev[j] : -1;
        // A move past the end of either text is no candidate.
        const canDel = xDelPrev >= 0 && xDelPrev < N;
        const canIns = xInsPrev >= 0 && xInsPrev - k <= M;
        if (!canDel && !canIns) {
          cur[j] = -1;
          continue;
        }
        // The candidate further into the old text, and the deletion when both
        // reach one point.
        const del = canDel && (!canIns || xDelPrev + 1 >= xInsPrev);
        let xx = del ? xDelPrev + 1 : xInsPrev;
        let yy = xx - k;
        while (xx < N && yy < M && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        cur[j] = xx;
        if (xx >= N && yy >= M) {
          D = d;
          kFinal = k;
          break outer;
        }
      }
    }
  }

  // Walk the trace back from the end, applying the same tie-break at every
  // step, collecting runs in reverse.
  const rev = [];
  const push = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let cx = N;
  let cy = M;
  let ck = kFinal;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const j = ck + d;
    const xDelPrev = j >= 2 ? prev[j - 2] : -1;
    const xInsPrev = j <= 2 * d - 2 ? prev[j] : -1;
    const canDel = xDelPrev >= 0 && xDelPrev < N;
    const canIns = xInsPrev >= 0 && xInsPrev - ck <= M;
    const del = canDel && (!canIns || xDelPrev + 1 >= xInsPrev);
    const xPre = del ? xDelPrev + 1 : xInsPrev;
    const yPre = xPre - ck;
    const snake = cx - xPre;
    if (snake > 0) push(KEEP, snake);
    push(del ? DELETE : INSERT, 1);
    if (del) {
      cx = xPre - 1;
      cy = yPre;
      ck = ck - 1;
    } else {
      cx = xPre;
      cy = yPre - 1;
      ck = ck + 1;
    }
  }
  if (cx > 0) push(KEEP, cx);
  rev.reverse();
  return rev;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  const oldParts = splitLines(oldText);
  const newParts = splitLines(newText);
  const n = oldParts.length;
  const m = newParts.length;

  // Identical texts are the first line alone.
  if (oldText === newText) {
    return `makefun-diff/1 old=${n} new=${m} hunks=0 deleted=0 inserted=0\n`;
  }
  const oldBare = n > 0 && !oldText.endsWith('\n');
  const newBare = m > 0 && !newText.endsWith('\n');

  // Intern every distinct line to a small integer; the code carries whether
  // the line ends with a newline, so code equality is line equality.
  const ids = new Map();
  let nextId = 0;
  const oldCodes = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let id = ids.get(oldParts[i]);
    if (id === undefined) {
      id = nextId++;
      ids.set(oldParts[i], id);
    }
    oldCodes[i] = id * 2 + (i === n - 1 && oldBare ? 0 : 1);
  }
  const newCodes = new Int32Array(m);
  for (let j = 0; j < m; j++) {
    let id = ids.get(newParts[j]);
    if (id === undefined) {
      id = nextId++;
      ids.set(newParts[j], id);
    }
    newCodes[j] = id * 2 + (j === m - 1 && newBare ? 0 : 1);
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && oldCodes[prefix] === newCodes[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && oldCodes[n - 1 - suffix] === newCodes[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  if (N === 0 && M === 0) {
    // Nothing between prefix and suffix: the texts are identical there.
  } else if (N === 0) {
    runs.push({ kind: INSERT, count: M });
  } else if (M === 0) {
    runs.push({ kind: DELETE, count: N });
  } else {
    runs.push(...myersRuns(oldCodes, newCodes, prefix, prefix, N, M));
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldParts[at], at === n - 1 && oldBare));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts[c.o + i], c.o + i === n - 1 && oldBare));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts[c.p + i], c.p + i === m - 1 && newBare));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts[at], at === n - 1 && oldBare));
  }
  return out.join('');
}
