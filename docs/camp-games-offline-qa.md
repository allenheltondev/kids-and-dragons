# Camp Games: cold offline launch QA (#814)

Goal: a family prepares the book once online, closes the app, then plays all four games on a trip
without opening any game online first.

## Automated command

```
npx vitest run packages/client/src/games/offline-launch.test.ts
```

This runs the headless core in `packages/client/src/games/offline-launch.ts` against a seeded
storage map (no network, no DOM). It covers: cold launch restore, each of the four games played
through finish and replay, hide-and-seek handoff, habitat matching, a sparse book, missing
artwork, reconnect with no game writes / XP changes / lost queued camp edits, and crew isolation.

It does not drive a browser. A browser spec for `/journal` with networking disabled needs the
production build (service worker), like `e2e/offline.spec.ts` (`npm run e2e:prod`); none has been
written for the four games yet.

## Installed-phone checklist (by hand)

Prepare the book online first. Close the app. Then:

- [ ] Airplane mode on, open the installed app, go to `/journal`: the book opens, and each game
      that is shown can be started without a network.
- [ ] Finish and replay each of the four games. Hide-and-seek hands the phone over; concentration
      matches habitats.
- [ ] Rotate portrait and landscape in the picker and in each game: nothing is cut off.
- [ ] Every button in the picker and games is easy to hit with a thumb (about 44 px or more).
- [ ] With "reduce motion" on in the OS, games and transitions do not animate heavily.
- [ ] A game that cannot be played offline is not offered, or says why.
- [ ] Turn airplane mode off: XP, the camp layout and any camp edits made offline are unchanged
      and still queued or saved; playing wrote nothing.
- [ ] Switch crews: no other crew's creatures or friends appear.

## Record of which checks ran

Use `recordOfflineChecks` names. Update this table when a check is run.

| Check | Status | How |
|---|---|---|
| hide-and-seek, who-am-i, whats-missing, concentration, handoff, habitat-matching, sparse-book, missing-artwork, reconnect-no-game-writes, crew-isolation, cold-offline-launch (core) | passed | `offline-launch.test.ts`, headless |
| Browser cold launch of `/journal` with networking disabled | not-run | no browser spec yet |
| journal-navigation (UI) | not-run | no browser spec yet |
| Installed phone: orientation, touch targets, reduced motion, airplane mode | not-run | needs a real device |
