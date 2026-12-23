# Repository cleanup — 2026-12-21

Owner-approved hygiene change on branch `repo-cleanup/untrack-generated-files`, based on
`main` at `12089b27db1369888efeee865797bb18203c7c92`.

Method: `git rm -r --cached` only. No file was deleted from disk in the working
checkout. No Git history was rewritten. Every removed file is still present in the
earlier commits and in this repository's history. No source, test, workflow,
report, fixture or research record was edited.

## Untracked from the index

| Path | Files | Size in working tree |
|---|---:|---:|
| `apex_app/node_modules/` | 194 | 18.18 MB |
| `stark/build*` (CMake build trees, binaries and objects) | 3,117 | 1,175.72 MB |
| `stark/test_phase1_gates.exe`, `stark/libstark_phase1.a` | 2 | 23.95 MB |
| `build/` (scratch run output and weights) | 47 | 22.18 MB |
| `p63final_coarse/`, `p63final_fine/`, `p63smoke_*` | 9 | about 0.04 MB |
| `.opencode/omnirush/inbox/` duplicate concept PDFs | 3 | 1.93 MB |
| Four root `workb7_diag_*.txt` files | 4 | 0.00 MB |
| **Total** | **3,376** | **about 1.24 GB** |

## Kept tracked

- All `apex_app/` source, tests, tools, reports and documentation. Dependencies are
  installed from `apex_app/package-lock.json` with `npm ci --ignore-scripts`.
- All `stark/` source, CMake files, design notes, reports, fixtures and research
  records.
- `work/` and `archive_recovery/` historical evidence (README asks that these stay).
- Root concept documents, `APEX_MISSION_PROGRESS.md`, `DEVELOPMENT_WORKFLOW.md` and
  the other reports.
- Fixture weight files under `stark/fixtures/` and `work/`, because they are
  test or evidence inputs, not build output.

## Notes

- `.gitignore` already ignored dependency trees and new build output. This change
  removes files that entered the index before those rules, or that were tracked
  scratch output.
- `README.md` historical-evidence text now records this cleanup.
- CI installs dependencies with `npm ci --ignore-scripts`, so untracking
  `apex_app/node_modules/` does not change CI behavior.
- This does not reduce the size of existing Git history. It reduces the size of a
  fresh checkout at this commit.
