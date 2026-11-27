# diff-speed

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every case exactly
as makefun-diff does, and `main.ts` is the program the harness runs.

Entry for the make.fun bounty:

https://make.fun/bounty/diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/freysiatiara/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/freysiatiara/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

## How it works

- Lines are interned to small integers (one `Map` pass over both texts), so
  the search compares ints instead of strings.
- Myers's greedy search runs over one small `Int32Array` per depth holding
  each diagonal's furthest-x value instead of per-step path objects, with
  make.fun's tie-break (a deletion wins when it reaches the same point as an
  insertion).
- The edit script is recovered by walking that trace back from the end,
  applying the same tie-break at every step; the patch is then formatted
  exactly as makefun-diff formats it (3 kept lines of context, hunks merged
  across at most 6 kept lines, `%` after a line with no trailing newline).

No dependencies, no network, no files read outside the repository.
