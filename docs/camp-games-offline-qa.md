# Camp Games offline launch QA (#814)

Part of the camp-games epic (#801). The claim to prove: a family can prepare the book
once, at home, close the app, and then play on a trip without opening any game online
first.

The repeatable coverage lives in two files:

- `packages/client/src/games/offline-launch.ts` — the pure core. No fetch, no DOM, no
  storage globals: storage is a seeded string map (what `localStorage` would hold), so
  "networking disabled" and "open `/journal` fresh" are simulated by seeding storage and
  launching cold. It prepares the book (`prepareOfflineBook`), restores it cold
  (`coldLaunchOffline`), runs the headless session journey (`offlineSessionReduce`),
  queues only legitimate camp edits (`queueOfflineCampEdit`), verifies the reconnect
  (`verifyReconnect`) and records which checks ran (`recordOfflineChecks` over the pinned
  `OFFLINE_CHECKS` list).
- `packages/client/src/games/offline-launch.test.ts` — the suite that drives it.

## The automated command

```sh
npm test -- offline-launch
```

(That is `vitest run` filtered to the file name; `npx vitest run
packages/client/src/games/offline-launch.test.ts` is the same thing spelled out.)
`npm run typecheck` covers the new module as well.

### What the suite covers, per pinned check

| `OFFLINE_CHECKS` entry | Automated coverage in `offline-launch.test.ts` |
|---|---|
| `cold-offline-launch` | Prepare once, then cold-launch restores only from the seeded strings: selected crew's catalog, xp, camp layout, queued edits. Failure statuses `not-prepared`, `no-saved-book`, `corrupt-storage`, `household-changed` each return an empty, leak-free result and never throw. Deterministic; a fresh launch keeps no prior session. |
| `hide-and-seek` | Minimum ≥1 setting + ≥1 friend; per-game asset blocking; start → handoff → replay → finish → restart journey. |
| `who-am-i` | Minimum ≥2 creatures; unavailable start stays in the picker with a kid-friendly message that names no content; finish and replay. |
| `whats-missing` | Minimum ≥1 camp piece; finish and replay. |
| `concentration` | Minimum ≥3 distinct ids, pool = `pictures` when non-empty else creatures+friends; habitat-match while playing; finish and replay. |
| `handoff` | Sets only while playing hide-and-seek; a no-op everywhere else; sticky for the session. |
| `habitat-matching` | Sets only while playing concentration; a no-op everywhere else. |
| `sparse-book` | A book with empty catalog buckets still restores (`ok`, `restored` — the journal opens); every game honestly reports `needs-discoveries`. |
| `missing-artwork` | An entry whose art the manifest lists under `missingArt` is restored with `art: null` (never a broken reference); a required asset listed in `missingArt` blocks with reason `missing-artwork`, otherwise `needs-download`; `needs-discoveries` wins over asset reasons but `missing` still lists the gaps. |
| `reconnect-no-game-writes` | Play (launch + session) never mutates storage — asserted with frozen inputs and before/after snapshots. `verifyReconnect` flags `saved-book-lost`, `crew-isolation`, `xp-changed`, `camp-layout-changed` (key-order-insensitive at every nesting level; array order is content), `queued-camp-edits-lost` and `gameplay-writes-queued`; extra legitimate edits are fine. `queueOfflineCampEdit` is the only write path and refuses `gameplay:` kinds and duplicate ids. |
| `journal-navigation` | Headless only: `open-picker` / `back` / `exit` walk camp → picker → playing and back, keeping finished games and replay counts. The real `/journal` navigation UI is **not** covered here — see the record below. |
| `crew-isolation` | Another crew's entries, hero, xp and layout never appear anywhere in the launch result (asserted over the serialized result); an unknown or null crew borrows nothing while the request is echoed; `verifyReconnect` flags a launched crew that is gone or whose hero changed. |

## Record: which checks actually ran

Mark every row **Pass**, **Fail**, **N/A** or **Not run** — never blank. This record is
for this change's commits; re-record after any change to the core or the game screens.

| Check | Result | Evidence |
|---|---|---|
| Headless core suite (`npm test -- offline-launch`) | Pass | 55 tests passed (`packages/client/src/games/offline-launch.test.ts`). |
| Type check (`npm run typecheck`) | Pass | `tsc --noEmit` clean for shared, canon, server, client and tools. |
| Full repo suite (`npm test`) | Fail (pre-existing) | 12373 passed, 227 failed, 32 skipped (12632 tests). Every one of the 227 failures also fails on the base commit 638c4614 run with the same command in a base copy (art not pulled in this environment, PIL missing) — "fails on base too"; the only base-only failure is `git ls-files --eol`, because the scratch base copy has no `.git`. This change adds 55 passing tests and no new failures. |
| Browser cold launch, networking disabled (`/journal` fresh, service-worker cache, real game screens) | Not run | Needs a real browser e2e environment; the issue records this as rubric-separate evidence. A person must run it: prepare the book online, enable airplane mode, kill the app, relaunch, open `/journal`, and finish + replay each game. |
| Journal navigation UI (existing `/journal` screens) | Not run | Headless session navigation is covered above; the real UI is not. A person must click through the journal offline. |
| Installed-phone checklist below | Not run | Device only. A person must run it on a real phone and record the pass here. |

## Installed-phone checklist

Run on a real installed phone (Home Screen icon, not a browser tab), on a build whose
commit you write down. Prepare at home on wifi first: open Camp Games once so the
offline prep stores the book and its assets.

| Check | How to do it | Expected |
|---|---|---|
| Airplane mode, cold launch | Enable airplane mode. Kill the app. Relaunch from the Home Screen icon and open `/journal` fresh. | The journal opens from the saved book with no network error. Each game shows either ready or an honest not-ready message — never a blank or broken screen. |
| Finish and replay each game | Offline, play hide-and-seek, who-am-i, what's-missing and concentration to the end, then replay each once. | Every game that the book supports plays start to finish and replays. A game the book cannot support says so in kid-friendly words and names no undiscovered content. |
| Handoff (pass-and-play) | In hide-and-seek, hand the phone to the next player. | The handoff works offline and the next player can take their turn; no answer content leaks to the waiting player. |
| Habitat matching | In concentration, make a habitat match. | The match registers offline and the game continues. |
| Orientation | Rotate the phone portrait ↔ landscape on the journal, the game picker and each game screen. | The layout reflows; nothing is clipped or overlapping; the game state is kept and play continues. |
| Touch targets | Tap every control: game cards, back, exit, replay, handoff, habitat choices. | Each target is big enough for a child's finger (about 44px or more) and spaced so a tap does not hit the neighbouring control. |
| Reduced motion | Turn on the OS reduce-motion setting, relaunch, play each game. | Large animations are reduced or gone; essential feedback (what moved, what matched) is still visible. |
| Reconnect | Turn airplane mode off, reopen the app, look at the camp and the queued edits. | No game writes appeared, xp is unchanged, and the camp edits queued offline are still queued exactly once — none lost, none duplicated. |

### Recording a pass

Copy the two tables into a comment on #814 (or a file linked from it): one row per
check above with **Pass / Fail / N/A / Not run** and a note, and a summary row per
device — date, tester, device, OS, build commit, and counts. Every Fail links the issue
filed for it; every N/A or Not run says why. The core's `recordOfflineChecks` keeps the
same discipline in code: checks that did not actually run are `not-run`, never `passed`,
and the record is `complete` only when every `OFFLINE_CHECKS` entry passed.
