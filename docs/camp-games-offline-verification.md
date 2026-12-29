# Camp Games: cold offline launch verification (#814)

A family prepares the book once online, closes the app, and plays on a trip without opening any game first.

## Automated command

    npx vitest run packages/client/src/games/offline-launch.test.ts

This covers the pure core in `packages/client/src/games/offline-launch.ts`: prepare, cold launch from seeded
storage strings, availability (sparse book, missing artwork), the headless journey (finish, replay, hide-and-seek
handoff, habitat matching), crew isolation, queued camp edits, and reconnect verification (no game writes, no XP or
camp layout change, no lost queued edits). `recordOfflineChecks` lists which of `OFFLINE_CHECKS` passed, failed or
were not run.

## Not automated yet

A real browser run (service-worker cache, `/journal` opened fresh with networking disabled, real game screens,
journal navigation) needs the shipped game UI wired to this core. It has **not** been run. Record it as `not-run`.

## Installed-phone checklist (manual)

Install the app, prepare the book online, force-close it, then:

- [ ] Airplane mode on: open `/journal` fresh; every ready game starts, finishes and replays.
- [ ] Orientation: portrait and landscape both keep every game usable; rotating mid-game loses nothing.
- [ ] Touch targets: every button and card is easy to hit with a thumb (at least 44 px).
- [ ] Reduced motion on in system settings: games play without large animation.
- [ ] A game missing downloads or artwork says so kindly and is not offered.
- [ ] Edit the camp offline, reconnect: the edit is kept, XP and the camp layout are unchanged by play.
- [ ] Switch crews: the other crew's creatures and friends never appear.

## What actually ran

| Check | Result |
| --- | --- |
| Core unit tests (all `OFFLINE_CHECKS` logic, headless) | passed |
| Browser cold launch of `/journal`, journal navigation | not-run |
| Installed-phone checklist | not-run |
