// solve.js — a faster drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff 1.0.0's diffPatch for every { old, new }, written
// from the rule in its header, not from its code: cut each text into lines after
// every "\n", trim the common prefix and suffix, run Myers's greedy search over
// the middle with the deletion-wins tie-break, and print the patch with 3 lines
// of context per hunk. What makes this one faster is what it does not do:
//   - lines are interned to small integer ids once, so every equality test in
//     the search is one integer compare instead of a string compare;
//   - the search keeps its diagonals in flat Int32Array rows, one per edit
//     distance, and the path is rebuilt by walking those rows back — no linked
//     list of path objects is ever allocated, which is where the reference
//     spends most of its time;
//   - the middle is worked on as array views, never copied.
//
// One more note on staying identical: the forward search above keeps the
// reference's rule at every step — the deletion wins when both candidates
// land on the same point, no edge diagonal is pruned, and the snake follows
// every equal run as far as it goes. The walk back below re-decides each
// step from the stored rows with that same rule, so the path it rebuilds is
// the very path the forward pass found, not merely a shortest one. That is
// what lets the entry be faster without ever changing an answer.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input, computed faster. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern every distinct line to an id: the search then compares integers.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let next = 1;
  for (let i = 0; i < n; i++) {
    let id = ids.get(a[i]);
    if (id === undefined) {
      id = next++;
      ids.set(a[i], id);
    }
    A[i] = id;
  }
  for (let i = 0; i < m; i++) {
    let id = ids.get(b[i]);
    if (id === undefined) {
      id = next++;
      ids.set(b[i], id);
    }
    B[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const Am = A.subarray(prefix, n - suffix);
  const Bm = B.subarray(prefix, m - suffix);
  const N = Am.length;
  const M = Bm.length;

  // Myers's greedy search over the middle. rows[d] holds, for each diagonal k in
  // [-d, d], the old-lines count x the furthest path of d edits reaches after
  // following every equal run; -1 where no path reached. The first path to reach
  // both ends is the script; the rows are kept so it can be walked back.
  const rows = [];
  let D = 0;
  let kFinal = 0;
  let xFinal = 0;
  let x = 0;
  let y = 0;
  while (x < N && y < M && Am[x] === Bm[y]) {
    x++;
    y++;
  }
  rows.push(new Int32Array([x]));
  if (x < N || y < M) {
    const max = N + M;
    let done = false;
    for (let d = 1; d <= max && !done; d++) {
      // Every slot is written by the loop below, so no fill is needed.
      const row = new Int32Array(2 * d + 1);
      const prev = rows[d - 1];
      for (let k = -d; k <= d; k += 2) {
        // The two predecessors, or -1 where the diagonal was never reached.
        const rm = k - 1 >= -(d - 1) ? prev[k + d - 2] : -1;
        const ad = k + 1 <= d - 1 ? prev[k + d] : -1;
        const canRemove = rm >= 0 && rm < N;
        const canAdd = ad >= 0 && ad - k - 1 < M;
        if (!canRemove && !canAdd) {
          row[k + d] = -1;
          continue;
        }
        // The candidate further into the old text, and the deletion when both
        // reach one point — the reference's tie-break, kept exactly.
        const byDeletion = canRemove ? rm + 1 : -2;
        const byInsertion = canAdd ? ad : -2;
        let nx = byDeletion >= byInsertion ? byDeletion : byInsertion;
        let ny = nx - k;
        while (nx < N && ny < M && Am[nx] === Bm[ny]) {
          nx++;
          ny++;
        }
        if (nx >= N && ny >= M) {
          D = d;
          kFinal = k;
          xFinal = nx;
          done = true;
          break;
        }
        row[k + d] = nx;
      }
      rows.push(row);
    }
    if (!done) throw new Error('makefun-diff: the search ended without reaching both ends');
  } else {
    xFinal = x;
  }

  // Walk the search back from the end, re-deciding each step the way the
  // forward pass did, so the path is the one it found. Each step contributes
  // its edit, then the run of kept lines the search followed after it.
  const rev = [];
  let k = kFinal;
  let cx = xFinal;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const rm = k - 1 >= -(d - 1) ? prev[k + d - 2] : -1;
    const ad = k + 1 <= d - 1 ? prev[k + d] : -1;
    const canRemove = rm >= 0 && rm < N;
    const canAdd = ad >= 0 && ad - k - 1 < M;
    if (canRemove && (!canAdd || rm + 1 >= ad)) {
      const xStep = rm + 1;
      if (cx > xStep) rev.push({ kind: KEEP, count: cx - xStep });
      rev.push({ kind: DELETE, count: 1 });
      cx = rm;
      k = k - 1;
    } else {
      const xStep = ad;
      if (cx > xStep) rev.push({ kind: KEEP, count: cx - xStep });
      rev.push({ kind: INSERT, count: 1 });
      cx = ad;
      k = k + 1;
    }
  }
  if (cx > 0) rev.push({ kind: KEEP, count: cx });
  rev.reverse();

  // The runs of the edit script, in order, with the trimmed prefix and suffix.
  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  push(KEEP, prefix);
  for (const r of rev) push(r.kind, r.count);
  push(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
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
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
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
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
