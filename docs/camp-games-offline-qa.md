# Camp Games offline launch QA (#814, epic #801)

Prove a family can prepare the book once, close the app, then play on a trip
without opening any game online first. The automated core is
`packages/client/src/games/offline-launch.ts` with its suite
`packages/client/src/games/offline-launch.test.ts`.

## Automated command

```sh
npx vitest run packages/client/src/games/offline-launch.test.ts
```

(Or as part of the whole suite: `npm test`.)

## What the automated suite covers — and actually ran

The suite is headless: storage is a seeded string map, there is no fetch, no
DOM and no service worker. It drives the full journey — prepare once, cold
launch offline, finish and replay each of the four games, handoff, habitat
matching, sparse book, missing artwork, reconnect verification, crew isolation —
and asserts play writes nothing.

| Check (OFFLINE_CHECKS id) | Status | Where |
|---|---|---|
| `cold-offline-launch` | ran (headless core) | `offline-launch.test.ts` — every launch status, failure leaks nothing |
| `hide-and-seek` | ran (headless core) | minima, start/finish/replay, handoff flag |
| `who-am-i` | ran (headless core) | minima, start/finish/replay |
| `whats-missing` | ran (headless core) | minima, start/finish/replay |
| `concentration` | ran (headless core) | minima (distinct picture ids), habitat-match flag |
| `handoff` | ran (headless core) | session flag while playing hide-and-seek only |
| `habitat-matching` | ran (headless core) | session flag while playing concentration only |
| `sparse-book` | ran (headless core) | sparse book still restores; per-game honesty |
| `missing-artwork` | ran (headless core) | art restored as null; missing-artwork reason |
| `reconnect-no-game-writes` | ran (headless core) | `verifyReconnect`: no xp/layout/edit loss, gameplay writes flagged |
| `journal-navigation` | **not run** (browser UI) | needs a real browser; see below |
| `crew-isolation` | ran (headless core) | other crew's entries appear nowhere; unknown crew borrows nothing |

`recordOfflineChecks` in the core records these honestly: absent checks are
not-run, never passed, and `complete` is only true when every check passed.
Browser and phone checks below are **not run** by this core and must stay
not-run until they run on a real device.

## Installed-phone checklist (not yet run — device only)

Run on a real installed phone (Home Screen / launcher icon), build commit
written down. These cannot be proven headless; record each as Pass, Fail or
Not run, never blank.

| Check | How | Expected | Status |
|---|---|---|---|
| Orientation | Rotate the phone in the camp, the game picker and each of the four games, portrait and landscape. | Layout refits, nothing cut off, nothing resets mid-game; the current game and round survive the turn. | Not run |
| Touch targets | Play each game with a thumb, including the smallest cards and the handoff Ready button. | Every target is comfortably tappable; no mis-taps on adjacent cards; the pass-and-play handoff button is easy to hit. | Not run |
| Reduced motion | Turn on the OS reduce-motion setting, then play each game. | No card-flip or transition animation that the setting should suppress; games remain fully playable and readable. | Not run |
| Airplane mode | Prepare the book online once, close the app, turn on airplane mode, reopen cold and play all four games; then reconnect. | Every prepared game opens and plays offline; no game writes, no XP change, no lost queued camp edits on reconnect; unavailable games say so honestly instead of failing. | Not run |

Journal navigation in the installed app (moving between the book's tabs and
back to the camp games offline) is likewise device-only and not run here.

## Recording a pass

Write the build commit, the device, and the result of every row above. The
headless rows are reproduced by the automated command; the device rows need a
person with a real phone. File any Fail as an issue linked from the epic (#801).
