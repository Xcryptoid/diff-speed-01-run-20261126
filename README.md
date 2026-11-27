# Diff two texts faster — diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![make.fun rank](https://make.fun/badge/diff-speed-01-run-20261126/Xcryptoid/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![make.fun reward](https://make.fun/badge/diff-speed-01-run-20261126/Xcryptoid/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` returns
exactly the same patch for every `{ old, new }`, in less CPU time.

## How it is faster

- Lines are interned to small integer ids once, so every equality test in the
  search is one integer compare instead of a string compare.
- The Myers search keeps its diagonals in flat `Int32Array` rows, one per edit
  distance, and the path is rebuilt by walking those rows back. No linked list
  of path objects is ever allocated — that allocation is where the reference
  spends most of its time.
- The trimmed middle is worked on as array views, never copied.
- The driver (`main.ts`) is the house baseline's own driver, unchanged.

## Measured on the practice set

Practice cases (4 cases, 20k–32k lines each, edit distances 3,477–3,979),
`run()` timed in-process on the same machine, median of 5 runs each:

| | baseline makefun-diff 1.0.0 | this entry |
| - | --------------------------- | ---------- |
| 4 cases, total | 1,334 ms | 542 ms |
| speedup | 1.00x | **2.46x** |

End to end (`node main.ts` on the practice set, including JSON parse and
startup): baseline median 1,617 ms, this entry median 895 ms (~1.8x).
All four practice answers are byte-identical to the reference's, and two runs
of the entry write byte-identical outputs.

## Layout

- `solve.js` — the entry: `run(input)` returns makefun-diff's patch.
- `main.ts` — the harness driver: reads `/input/cases.json`, answers each
  case with `run`, writes `/output/answers.json`.
