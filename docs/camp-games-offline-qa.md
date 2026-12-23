# Camp Games: cold offline launch QA (#814)

Part of epic #801. Proves a family can prepare the book once, close the app,
then play all four camp games on a trip without opening any game online first.

The pure core lives in `packages/client/src/games/offline-launch.ts`: no fetch,
no DOM, no storage globals. Storage arrives as a seeded string map (what
`localStorage` would hold), so every check below is deterministic and runs in
Node.

## Automated command

```sh
npx vitest run packages/client/src/games/offline-launch.test.ts
```

Or as part of the full suite:

```sh
npm test -- offline-launch
```

The suite covers, headless and offline by construction:

| Check id | What the suite proves |
| --- | --- |
| `cold-offline-launch` | Prepare once online, then `coldLaunchOffline` restores purely from the seeded storage strings: catalog, xp, camp layout, queued camp edits. No fetch, no globals, no prior session. |
| `hide-and-seek` | Availability minima (≥1 setting + ≥1 friend), start, replay, finish. |
| `who-am-i` | Availability minima (≥2 creatures), start, replay, finish. |
| `whats-missing` | Availability minima (≥1 camp piece), start, replay, finish. |
| `concentration` | Availability minima (≥3 distinct picture ids; pool = `pictures` when non-empty, else creatures+friends), start, replay, finish. |
| `handoff` | `handoff` while playing hide-and-seek sets the pass-and-play flag; otherwise a no-op. The session never carries catalog or answer content. |
| `habitat-matching` | `habitat-match` while playing concentration sets the flag; otherwise a no-op. |
| `sparse-book` | A book with empty buckets still restores (`status: "restored"`); every game honestly reports `needs-discoveries`. |
| `missing-artwork` | An entry whose art is in the manifest's `missingArt` restores with `art: null`; games requiring that art report `missing-artwork`, others are unaffected. |
| `reconnect-no-game-writes` | `verifyReconnect` after a full play session: no `xp-changed`, no `camp-layout-changed` (key-order-insensitive deep compare; array order is content), no `queued-camp-edits-lost`, no `gameplay-writes-queued`. Play never mutates storage; `queueOfflineCampEdit` is the only write path and refuses `gameplay:` kinds. |
| `crew-isolation` | Another crew's entries never appear in the result; an unknown crew borrows nothing; `verifyReconnect` flags `crew-isolation` if the launched crew is gone or its hero changed. |
| `journal-navigation` | **Not run here.** Browser UI (opening `/journal` fresh with networking disabled, real game screens, service-worker cache) is rubric-separate evidence; see `e2e/offline.spec.ts` for the book-offline browser suite. |

`recordOfflineChecks` records which checks actually ran. Absent checks are
`not-run`, never passed; output order is pinned to `OFFLINE_CHECKS` order.
Browser and phone checks not actually run must be recorded not-run.

## Installed-phone checklist

Run by hand on a real phone with the app installed (Home Screen icon), on a
build whose commit you know. These are device-only checks; the automated suite
cannot prove them. Mark each **Pass**, **Fail** or **Not run**, never blank.

| Check | How | Expected |
| --- | --- | --- |
| Orientation | Rotate the phone in the camp screen, the game picker and each of the four games, mid-round. | Layout refits with nothing cut off. Nothing resets: same screen, same round, same hiding place or card positions. |
| Touch targets | Tap every button in the picker and in each game with a thumb, including the smallest (hint, back, card flip). | Every target is comfortably tappable; no mis-taps on neighbours; nothing needs a precise fingertip. |
| Reduced motion | Enable the OS reduce-motion setting, then play each game. | No card-flip or crossfade animation that the setting should suppress; feedback is still clear without motion. |
| Airplane mode | Prepare the book online once, close the app, enable airplane mode, relaunch from the Home Screen icon, open `/journal`, and finish and replay each game. | The book opens with no signal. Every prepared game is playable start to finish. No game writes, no XP change, no lost queued camp edits when the signal returns. |

## What ran and what did not

- **Ran (automated, this commit):** all of the headless core checks listed
  above except `journal-navigation` — 71 tests in
  `packages/client/src/games/offline-launch.test.ts`, plus `tsc --noEmit -p
  packages/client`.
- **Not run (needs a real device or browser):** `journal-navigation` (browser
  cold launch of `/journal` with networking disabled against a production
  build), and the entire installed-phone checklist above (orientation, touch
  targets, reduced motion, airplane mode). These are recorded not-run until
  someone runs them on a real implemented tree and records the results here or
  in a linked pass record.
