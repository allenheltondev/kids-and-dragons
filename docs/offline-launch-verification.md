# Camp Games: cold offline launch verification (#814)

Proves a family can prepare the book once, close the app, and play all four games with no network.

## Automated command

```
npx vitest run packages/client/src/games/offline-launch.test.ts
```

The core is `packages/client/src/games/offline-launch.ts` (pure: seeded storage map in, no fetch, DOM or storage globals).
The test covers: prepare and cold launch from storage alone, every failure status, crew isolation and unknown crew,
sparse book, missing artwork, finish and replay of each game, hide-and-seek handoff, concentration habitat matching,
zero gameplay writes, queued camp edits surviving, and reconnect verification (no XP, layout or queued-edit changes).

## Installed-phone checklist (manual)

Prepare the book online once, fully close the app, then turn on airplane mode and open `/journal` fresh.

- [ ] Orientation: journal and each game work in portrait and landscape, with no clipped controls after rotating mid-game.
- [ ] Touch targets: every button is easy to hit with a thumb (about 44 px or larger).
- [ ] Reduced motion: with the OS setting on, games show no large animations and still finish.
- [ ] Airplane mode: all available games start, finish and replay; hide-and-seek handoff and habitat matching work.
- [ ] Sparse crew: games that need more discoveries are not offered.
- [ ] Reconnect: XP, camp layout and queued camp edits are unchanged; no game wrote anything.
- [ ] Journal navigation and switching crews still work; no other crew's discoveries show.

## Which checks actually ran

Record results with `recordOfflineChecks`. In this change:

| Check | Status |
| --- | --- |
| cold-offline-launch, hide-and-seek, who-am-i, whats-missing, concentration, handoff, habitat-matching, sparse-book, missing-artwork, reconnect-no-game-writes, crew-isolation | passed (headless core test only) |
| journal-navigation | not-run (needs the real UI) |
| Browser cold launch with service worker and networking disabled | not-run |
| Installed-phone checklist above | not-run |
