#!/usr/bin/env node
/**
 * The payload gate — `npm run perf:bundle`.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS AND NOT A FRAME-TIME TEST
 *
 * The obvious CI performance check is "a frame must cost under N milliseconds",
 * and it was written, and it was deleted. Two measurements killed it: the
 * scene's tick costs about 0.007ms against a fake stage, and going from 8
 * figures to 32 moves that by 1.5x — fixed work dominates, and a real fight
 * has three heroes and five wisps (spec §7.1). A deliberately quadratic tick
 * passed the budget comfortably. A green test that survives sabotage is worse
 * than no test: it is a claim nobody checked.
 *
 * Frame time is measured where frames exist — on the machine driving the
 * television, with `?perf` (client/src/world/frame-stats.ts).
 *
 * What CI *can* measure honestly is what the machine has to fetch before
 * anything appears. That number is deterministic, it is a real constraint —
 * the display client loads over house wifi onto a laptop somebody wants
 * working within a minute of sitting down — and it regresses silently, which
 * is exactly what a gate is for. An accidental `import` of Pixi into the first
 * paint does not slow a frame down; it triples what a cold start costs — and
 * it happened, silently, for as long as this gate weighed only the entry file
 * (FIRST_PAINT_BUDGET_KB says how).
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const DIST = path.join(ROOT, "packages", "client", "dist");

/**
 * What the first paint may cost, uncompressed.
 *
 * The first paint is what stands between opening the URL and seeing the join
 * screen; everything else — the room's panels (`App` lazily imports both
 * layouts), the renderer, the figures, the scene — is loaded behind `lazy()` and
 * arrives while somebody is already reading something. That split is the
 * architecture (`WorldView` lazily imports `PixiStage` the same way), and this
 * is the number that notices when it stops being true.
 *
 * It is the entry chunk **and every chunk the entry statically imports**, not
 * the entry file alone. The bundler hoists modules that the entry shares with
 * a lazy chunk into chunks of their own, and the entry imports them before it
 * runs, so they are on the critical path exactly as if they were inlined. The
 * gate used to weigh the entry file alone, and it was green at 380KB while the
 * page fetched 915KB before it could paint: one static `import` of a helper
 * from `FrameMeter.tsx` had pulled the scene, Pixi and the figures into the
 * entry's graph, and the bundler had filed all of it under other names. A
 * lazy `import()` is only lazy if nothing imports the same module eagerly.
 *
 * Set a little above today's measurement rather than at a round figure: a
 * budget with slack for one honest feature is a budget people keep, and one
 * that has to be raised every sprint is a budget people delete. (Measured at
 * 287KB when the room went lazy, most of it react-dom.)
 *
 * 302 -> 305 for pairing (#281): the three `Api` methods ride in the shared
 * client every phone loads, and the home screen reads `?pair=` and draws two
 * links. The pairing screens themselves, and their QR, are lazy chunks.
 *
 * 305 -> 315 on 2026-10-18, deliberately. The 287 slack went to the features
 * that have to be on the home screen: sign-in and groups (#248), shared
 * tablets (#250), host controls and quiet mode (#263, #260), with visitors
 * and safe names (#249, #253) each adding about a KB more. 315 is that plus
 * slack for those, not a new round number; a large accidental import (Pixi,
 * the figures, the scene) still fails it by a wide margin.
 *
 * Back to about 310 measured, the same day, with the cap left at 315 (#300):
 * the Cognito client (sync/auth) and the organizer store now load when a
 * grown-up starts signing in (store/keepsake.ts), not with the home screen.
 * Only the keepsake store's small state stays eager, because the home screen
 * reads it. This gate weighs the static graph only; e2e/lazy-sign-in.spec.ts
 * proves the home screen does not fetch them at runtime either.
 *
 * Down to about 296 measured, cap still 315 (#318): the sound engine, synth and
 * sample table (the 17KB `audio` chunk) load after first paint. `App` lazy-loads
 * `AudioControl`, and `CreationFlow` and `WorldMapPanel` import the cue seam
 * (`audio/cue`) rather than the `audio` barrel, which re-exports the engine and so
 * pulled it back in. Nothing on the home screen may import that barrel.
 * e2e/lazy-audio.spec.ts holds the engine's request open and checks the home
 * screen still works, since this gate weighs only the static graph. Left alone on
 * purpose: `encounter` (shared/encounter.ts, 10KB) and the game store, which the
 * entry's own code uses.
 *
 * About 312 measured, cap still 315 (#388): `@kad/shared` is marked
 * `"sideEffects": false`. Without it the bundler kept every shared module a
 * lazy chunk used next to the shared index, which every page loads, so the
 * spectator rules, used only once somebody is watching, cost every first
 * paint. No shared module does anything on import, and none may: the flag
 * lets the bundler drop a module nothing uses.
 *
 * 315 -> 318 on 2026-10-25, deliberately (matchups, #488). 316KB measured. The
 * 1KB that landed in the first paint is the bestiary: `loadBestiary` rides the
 * shared client and the store's content batch, which every phone loads, so the
 * check badge can read a creature's opinions offline. Everything else the
 * feature added (the matchup engine, the hints, the field guide sections) is in
 * lazy chunks; `matchups` is its own 3KB chunk.
 */
// 318 -> 320 for story interactions (#493): 319KB measured. The store needs
// stable interaction/relay turn identity; the controls and visuals stay lazy.
// 320 -> 322 for the privacy page (#523): 321KB measured, 320 before it. The 1KB
// that landed in the first paint is the `/privacy` route and the link on both
// start screens, which has to be there before anyone joins or hosts. The page
// itself, its words and the "what we store" text it shares are lazy chunks.
// 322 -> 324 for spoken names and mini-game clocks (#552, #566): 324KB measured, 322 before.
// About 1KB is the name rewording on the `speak()` seam, which is in the entry and must say
// "hero" before any speaker can; the other is the store recording each state's server stamp,
// which has to see every state as it lands, before a lazy screen exists to ask. The surface
// list, the interaction controls and their clock maths stay in lazy chunks.
// 324 -> 326 for naming crews and asking before new heroes resume one (#580): 325KB measured,
// 324 before. The crew names list now lives in @kad/shared (the server picks from it, the Room
// panel offers it), and the store carries the rename and keep-going host controls beside the
// other host controls it already holds. The Room panel and the lobby that use them stay lazy.
// 326 -> 328 for another TV in another place (OtherScreen.tsx): 327KB measured, 325 before.
// The first paint carries the start screen's one quiet link and the code it reads from a
// `?screen=` link, and the store the two host/follower calls beside the controls it already
// holds. The code card and the Room panel's section are their own lazy chunk (about 6KB).
// 328 -> 330 for combat planning: the shared preview protocol and mission state
// add 1KB to the entry graph (329KB measured). Combat surfaces remain lazy.
// 330 -> 332 for Phase 2 camp. Its base branch measures 331KB at first
// paint, and #623's artwork and tent tinting leave that measurement unchanged.
// Down to 327KB measured, cap still 332, after Phase 3 sat at 332 exactly: the start
// screens imported `randomName` from creationContent.ts, which put the creation cards'
// matchup lines and the whole shared matchups chunk (3KB) in every first paint; the names
// are their own module now (screens/hero-names.ts). And the display dock reads the plate's
// height and the head's reach from world/story-inset.ts, so the framing maths in
// stage-inset.ts (the camp's cover top among them) stays with the lazy stage.
// 332 -> 334 on 2026-11-13: the same nineteen chunks, the entry a little larger. Nothing lazy
// moved in. What grew is what every screen needs before it draws: which file a painting is
// drawn from on this device (world/art-paths.ts, the half-size and full-size WebP rules) and
// `useRunStateFields` in the store. 333KB measured after sitting at 332 exactly.
// 334 -> 336 for camp free play (#785): 335KB measured. About 1KB is the
// bounded camp-play parser and relay queue in the shared channel/store, which
// must hear live room events before a camp screen opens. No camp UI, artwork,
// renderer, or audio engine moved into the first-paint graph (18 chunks).
const FIRST_PAINT_BUDGET_KB = 336;

/**
 * Everything, including what is lazily fetched.
 *
 * A ceiling on the whole payload, because "it is lazy" stops being an answer
 * somewhere — the renderer still has to arrive before the first fight, over
 * the same wifi.
 *
 * 1400 -> 1425 on 2026-10-24, deliberately (#479). Pixi 8.20 to 8.22 added
 * about 41KB of WebGPU machinery (render bundles, depth-stencil targets, shader
 * overrides), all of it in the lazy stage chunks: the first paint did not move
 * (315KB). 1415KB measured with the bump, 10KB of slack. React 19.3 was not
 * taken for the opposite reason: it grew the first paint, which this budget
 * cannot give back (see .github/dependabot.yml).
 *
 * 1425 -> 1440 on 2026-10-25, deliberately (matchups, #488). 1432KB measured.
 * The matchup hints, the field guide's "Fighting it" and "Good at" sections and
 * the creation cards, all in lazy chunks; the first paint grew 1KB (see above).
 */
// 1440 -> 1460 for nine reusable story mechanics (#493): 1452KB measured,
// mostly the lazy StoryInteraction and InteractionExtras controls and views.
// 1460 -> 1475 for the privacy page (#523): 1467KB measured, 1457 before it. The
// policy's words and its page are a lazy chunk; nothing else moved.
// 1475 -> 1505 on 2026-10-28, deliberately (#493 playtest). 1497KB measured. The
// mini-games became full-screen boards with real play (pads, a TAP pad, a lever,
// catch and flick, stamps, room sounds); the StoryInteraction chunk went 18KB to
// 45KB (13KB gzipped), all lazy. The first paint did not move (320KB).
// 1505 -> 1515 for campaign epilogues (#562): 1506KB in CI, 1507KB locally.
// The StoryPlates reel now also plays endings, with the epilogue hook and
// staged narration in lazy room screens. First paint kept its 322KB cap then;
// the paintings themselves are fetched separately and are not JavaScript.
// 1515 -> 1520 for crew setup and child-friendly creation: 1518KB measured.
// The editable strength suggestion, optional choice details, lobby readiness
// and creation-only hero greeting live in the lazy room/layout graph. First
// paint remains within its unchanged 324KB cap; painted assets remain files.
// 1520 -> 1525 for the hero picker saying what holds each hero (#596): 1522KB
// measured. The card lines, the dimmed can't-sit card, its tap-to-recheck and the choice note are in
// the lazy WelcomeBack/room graph; first paint did not move (325KB of 326KB).
// 1525 -> 1533 for another TV in another place: 1530KB measured, 1522 before. About 6KB is
// the lazy OtherScreen chunk (the leader's code card and the other TV's code entry), the
// rest the first-paint lines above.
// 1533 -> 1461, down, for leaving Pixi's WebGPU and canvas renderers out of the build
// (packages/client/pixi-webgl-only.ts): 1458KB measured with the other-TV work in, 1530 before it. The stage only ever
// asks for WebGL, but Pixi 8 registers all three renderers' adaptors at load, so their code rode
// in the stage chunks every TV fetched (the 8.22 bump above was most of it). A TV opening a fight
// fetches 73KB less JavaScript. First paint did not move (327KB). Keep this close to the
// measurement: a feature that needs more gives something back, or raises it as its own decision.
// 1461 -> 1462, deliberately, for recorded narration (#546, PR #593): 1462KB measured, 1458 before
// it. The clip speaker (which now also carries the device voice) in the lazy read-aloud chunk, the
// engine's voice bus and the narration panel's speaking mark, about 4KB, all lazy; first paint did
// not move (327KB). Agreed with the owner as its own decision rather than a give-back, and set to
// the measurement with no slack: the next feature that needs more gives something back.
// 1462 -> 1470 for the mini-game depth pass: seven versioned game loops and their phone/TV
// surfaces measure 1469KB total, versus 1454KB before this feature. First paint stays 328KB.
// This is an explicit feature cost, not a dependency bump; assets reuse the painted inventory.
// 1470 -> 1485 for combat planning: the deterministic enemy planner is now
// visible on phone/TV, with fighter inspection, suggestions and mission rules.
// 1481KB measured; existing biome and character art is reused, no dependency added.
// 1485 -> 1525 for the crew's camp (#613, #614, #615): 1523KB measured in CI
// and locally. Lane walking, moments, framing, the still fallback and registered
// kit tinting live in the lazy room/renderer graph. This is the explicit cost
// of the new camp feature, with no dependency added; first paint remains 329KB
// under its unchanged 330KB cap. Painted PNG/WebP assets are fetched separately.
// 1525 -> 1528 for the requested camp composition pass: 1526KB measured.
// Soft contact/cast shadows reuse existing textures, with no new dependency or
// art downloads. The shared light direction and kit placement stay in the lazy
// renderer. First paint is unchanged at 329KB under its existing 330KB ceiling.
// 1528 -> 1533 after merging main's combat presentation and the updated lobby,
// plus owner-relative camp kit sizing (#615). The integrated head measured
// 1531KB in Linux CI (run 41923372911), first paint still 329KB. The extra code
// stays in the lazy room/renderer graph; no dependency or first-paint allowance
// changed. Retain 2KB of slack and verify this cap against the next CI build.
// 1533 -> 1538 for the parent camp branch's queue/visibility pass (1d5e052a):
// 1536KB measured in Linux CI run 41934647049 after its automatic merge.
// Heroes leave the trailhead line cleanly and framing keeps every figure on
// screen. This adds lazy camp code; first paint remains 329KB. Keep 2KB slack.
// 1485 -> 1490 for the wagon defense benchmark: native wagon travel, shared
// state-derived progress/defender views and the departure payoff add ~5KB.
// First paint stays 329KB; no dependency is added. Wagon art warms with the chapter.
// 1538 + 5 = 1543 when the camp branch met main's wagon benchmark (#634): the
// two raises were made separately from 1485, so they add. The merged build
// measured exactly 1543KB locally, first paint 329KB; keep 2KB of slack for CI.
// 1545 -> 1616 for Phase 2 camp. Its base branch measures 1609KB with
// the shop, kit panel and stage-2 renderer. #623 adds 5KB for tent cloth
// masks and their renderer wiring. The art files are fetched separately.
// The integrated build measures 1614KB in CI and locally.
// 1616 -> 1642 for the Phase 3 camp integrated with main. The merged build
// measures 1639KB with the stage 3 and 4 layouts, shop art metadata and
// painted footprints in the lazy camp code. First paint stays at 331KB.
// 1642 -> 1646 when Phase 2 met main's Gemfall fight reworks (#639 to #644):
// the merged build measures 1644KB locally and in CI, first paint 331KB.
// Keep 2KB of slack for CI.
// 1646 -> 1650 for the six later camp backdrops (#649). Their lane layouts
// bring the lazy camp payload to 1648KB in CI. The WebPs are fetched separately
// and first paint stays at 331KB. Keep the existing 2KB of slack.
// 1650 -> 1654 for camp terrain accents (#652) integrated with the friend
// habits and latest main. The measured total is 1652KB, with first paint
// still at 331KB. Keep 2KB of slack.
// 1646 -> 1658 for the camp's friends (#624): its base (88ed7f5) measures
// 1645KB locally, and with friends 1656KB. About 8KB is lazy camp code (who is
// out, the friend spots and their overlap rules, the TV's tap queue and words,
// the phone's buddy picker and Call over buttons); the rest is the friend-tap
// relay in the store and channel, which every screen hears. First paint goes
// from 331KB to 332KB, at its budget. Keep 2KB of slack for CI.
// 1658 -> 1666 when #624 (friends, 1646 -> 1658 above) met #627 (frame
// stages 3 and 4, the camp in the chapter's terrain and Travel Mode's Camp
// button, which on its own branch raised 1646 -> 1648): one raise for both.
// The merged build, with the friends sitting at an indoor rest's packed row
// too, measures 1664KB locally, first paint 332KB, at its budget. Keep 2KB of
// slack for CI.
// 1666 -> 1673 when Phase 3 (#624, #625, #627; 1666 above) met main's later
// backdrops, friend habits and terrain accents (#649, #651, #652; 1646 -> 1654
// on main): one raise for both. The merged build, with main's habits folded
// into #624's friends and the accents drawn on the shrunk and framed camps,
// measures 1671KB locally, first paint 332KB, at its budget. Keep 2KB of
// slack for CI.
// 1673 -> 1677 for an indoor rest's friend taps (#624, the #654 review): the
// packed scene says a tapped friend's words with a hop (scene.ts, camp-taps.ts
// `createWordsTaps`, `routeFriendTap`), and the still stage does the same
// without WebGL (still-friend-taps.ts). All of it in the lazy scene and still
// stage chunks: the merged build measures 1675KB locally, first paint 332KB,
// unchanged at its budget. Keep 2KB of slack for CI.
// 1677 -> 1694 for the adventure book's Camp tray (#629): the tray is its own
// lazy chunk (CampPane, about 9KB with its CSS), and the book's kit queue and
// its sender (store/kit-queue.ts, store/book-kit-sync.ts) ride the lazy journal
// chunk. 1692KB measured, first paint 332KB, unchanged at its budget. 2KB of slack.
// 1694 -> 1696 for the #656 review fixes (the book's memory-only queue, the
// camp-read marker): 1694KB measured, first paint 328KB. 2KB of slack again.
// 1696 -> 1707 for the camp's light (Pixi's blur filter for the shadow layer)
// and the last three terrain accents' paintings: 1705KB measured, first paint
// 328KB. 2KB of slack again.
// 1707 -> 1709 for the fire's glow, the back lanes' haze and the indoor rest's
// shadows (ground-shadows.ts shared with the story stage): 1707KB measured,
// first paint 328KB. 2KB of slack again.
// 1709 -> 1711 for the camp's air (camp-air.ts: snow, embers and seeds over the
// three backdrops with no painted accent): 1709KB measured, first paint 328KB.
// 2KB of slack again.
// 1711 -> 1716 for the book's kit dressing room (BookKit.tsx: her pitch, the
// shelves of painted tiles) in the lazy Camp chunk: 1714KB measured, first
// paint 328KB unchanged. 2KB of slack again.
// 1716 -> 1717 for the #661 review fixes (every shelf's art warmed for offline,
// a family tablet's taps shown at once and sent in order): 1715KB measured,
// first paint 328KB. 2KB of slack again.
// 1717 -> 1735 for the hero's name style (#664, docs/hero-looks.md §7.2): the
// looks catalog (content/looks.json) and the name's title and frame on every
// surface that shows a hero's name (HeroName, world/nameplate.ts with a small
// nine-slice of its own rather than Pixi's), the table's Look editor in the
// camp panel, and the book's Look page in its own lazy chunk. 1733KB measured
// (main measured 1715KB), first paint 328KB unchanged. 2KB of slack again.
// 1735 -> 1756 for the hero's colour (#666, docs/hero-looks.md §5): 1754KB measured,
// first paint 328KB unchanged. The tinter is never in the first paint, and is not
// fetched at all until a hero with a colour stands on a painting with a mask: its
// cache and sliced pass are their own lazy chunk (about 8KB), and the worker that
// runs the pass off the main thread is a separate file (about 5KB) that repeats the
// colour swap, because a worker cannot share the page's chunk. The rest is the 36
// starter colours in the looks catalog (content/looks.json, about 5KB, with the
// name style's chunk), the Color shelf and the stages' retint and release. 2KB of
// slack again.
// 1756 -> 1764 for earned looks and the special coats (#669, docs/hero-looks.md
// §5.5, §6): 1762KB measured, first paint 329KB (cap 332 unchanged). The shimmer's
// Pixi layer is in the stage chunk and its DOM overlay and stylesheet with the
// portraits' chunk; neither is in the first paint. The first paint gains only the
// channel's well-formed check of the broadcast's `lookUnlocks` and its hand-off to
// the kit's news, beside `kitUnlocks` (a few hundred bytes). The rest is the 12
// earned colours and their effects in the looks catalog (bundled where #666's 36
// are), the two-tone case in the tinter and its worker, the look news' words, and
// the book's receipts. 2KB of slack again.
// 1764 -> 1773 for two colours per hero and whole-figure specials (#662,
// docs/hero-looks.md §4.2, §5.2, §5.5): 1771KB measured, first paint 329KB unchanged
// (cap 332). Nothing new is in the first paint: the sparkle overlay and its
// stylesheet ride the portraits' chunk, the Pixi sparkle layer the stage chunk,
// and the tinter's two-part and gold passes its own lazy chunk and worker as
// before. Most of it is the 42 accent colours and the specials in the looks
// catalog, bundled where #666's colours are; the rest the second colour shelf
// and the Special shelf, and the swap's lightness and chroma histograms. 2KB of slack again.
// 1773 -> 1776 for the 24 base paintings' colour masks (#667): 1774KB measured with
// main's retention work (#681) in, first paint 329KB unchanged. The growth is the
// mask list in assets/manifest.json (coatMasks.paintings), which the client bundles
// so it never asks for a mask that doesn't exist: with the list emptied the total is
// 1773KB. The masks themselves are fetched assets, not bundle. 2KB of slack again.
// 1776 -> 1784 for the 72 class paintings' and 72 gear portraits' colour masks (#668):
// 1782KB measured, first paint 329KB unchanged. The growth is again only the mask
// list (144 more paths in coatMasks.paintings): with just the 24 base entries the
// total is 1774KB. 2KB of slack again.
// 1784 -> 1788 for making new pieces and looks hard to miss (#688): the Camp button's
// New!, kept across a reload (store/kit-news.ts `useCampNew`), the news toast's Try it on
// that opens Camp at the piece, and the look editor at the chapter's end. 1786KB measured,
// first paint 329KB unchanged. 2KB of slack again. (#686 had trimmed main to exactly
// 1784KB, so there was none to spend.)
// 1788 -> 1792 for the book in the game (#689): the tray's Book on every seated phone, and
// the book, while its kid is seated, keeping her presence beat, saying when the game waits for
// her and handing her kit and Style taps to the game's Camp in downtime (screens/book-table.tsx).
// 1790KB measured, first paint 330KB (cap 332 unchanged). About half is the new code; the rest
// is the bundler regrouping what the book's lazy chunks now share with the game's (the camp
// panel's store, the presence beat, book-table) into four more small chunks, and 12KB of the
// entry into two chunks it imports, the same code. 2KB of slack again.
// 1792 -> 1799 on 2026-11-10 for the terms of use page (`/terms`): its words
// (screens/terms-of-use.ts) and screen in a lazy chunk of their own, opened only from the
// footer. 1797KB measured; main measured 1792KB, exactly at its budget, so none of the +5KB
// could come from slack. First paint 331KB (main 330KB), the footer's Terms link and the
// route, under its 332KB cap. 2KB of slack again.
// 1799 -> 1802 on 2026-11-10 for "This device" on the Accounts and devices screen
// (screens/LeaveDevice.tsx, store/leave-device.ts): who a device plays as, and a way for it to
// stop. 1800KB measured against main's 1797KB, so the 2KB of slack covered all but the last
// 1KB. The card and its logic are in the account screen's lazy chunk; the two API calls and
// `forgetPlayerDevice` are in the entry. First paint 331KB, unchanged. 2KB of slack again.
// 1802 -> 1805 on 2026-11-12 for playing the recorded plates and help sheet: the manifest
// lookup for campaign and help addresses (`manifestOfAddress`, `helpAddress`), the per-plate
// addresses on `StartPlates`, and the reel's title-then-recording split. 1803KB measured, 1KB
// over, the code spread over the entry and the lazy read-aloud and help chunks. First paint
// 331KB, unchanged. 2KB of slack again.
// 1805 -> 1808 on 2026-11-12 for fetching the narration ahead (speech/voice-prefetch.ts): the
// scenes-ahead walk and its hook in the entry, `prefetchNarration` and `stopPrefetchNarration`
// in shared `speak.ts`, and the clip speaker's queue and in-memory clip cache in the lazy
// read-aloud chunk. 1806KB measured, 1KB over. First paint 331KB, unchanged. 2KB of slack again.
// 1808 -> 1816 on 2026-11-13 for the playtest fixes (#767): the TV letting go of art it no
// longer draws and decoding the next scenes' ahead (world/art-memory.ts, art-upkeep.ts, in the
// stage chunk), a phone's kit and look taps shown at once (store/own-edits.ts), narration
// starting on its first clip with a pause between clips (the lazy read-aloud chunk), and a
// phone keeping its renewed device token (`keepRenewedDeviceToken`, in the entry). 1814KB
// measured against main's 1806KB. First paint 332KB, at its cap. 2KB of slack again.
// 1816 -> 1820 on 2026-11-13 for keeping a chapter's voices for no signal (#547): the lazy
// "Keep this chapter's voices" panel and its voice-pack helpers (in the Help chunk's reach, not
// the first paint). 1818KB measured on top of #767, 2KB over. First paint 332KB, unchanged. 2KB of slack again.
// 1820 -> 1823 on 2026-11-13 for the smoothness pass, on top of #765: the acting phone applying
// the step its own response carries and the sequencer dropping a held patch's second copy (the
// entry), the decode-ahead ordered by backdrop, cast and fight with the music of scenes ahead,
// the stage asleep under a plate reel, its pixel cap, two music loops kept (the stage and audio
// chunks), and the half-size art rule. 1821KB measured against main's 1818KB. First paint
// 332KB, unchanged. 2KB of slack.
// 1823 -> 1826 on 2026-11-13 for the second smoothness pass: the art copy rules (the entry),
// the memoised narration plate and combat controls, the board's nameplate fitting on change and
// the firelight worked out once (the stage chunk). 1824KB measured, 1KB over. 2KB of slack.
// 1826 -> 1834 on 2026-11-14 for the playtest notes (#780): going into a tent at camp (the
// CAMP_TENT intent, the tent mark on the stage, its buttons), the phone's Camp panel rebuilt as
// pages behind tabs with decoration chips, the plates waiting for the voice, a rest's way on asked
// as "Everyone ready?", and the screens leaving out a removed player (the store, in the entry).
// 1832KB measured against main's 1826KB. First paint 333KB against main's 332KB. 2KB of slack.
// 1834 -> 1837 on 2026-11-14 for party skill turns (#779): per-hero completion and
// reconnect accounting, fair turn rotation, and the explicit finish confirmation. The merged
// build measures 1835KB (333KB first paint, unchanged); this leaves 2KB of total slack.
// 1837 -> 1842 on 2026-11-14 for the goal card's trail and chances (#783): the milestones named
// once ticked (`doneLabel`), the trail of how far along, and bonus objectives shown as chances
// with the walk that says whether this party can still take one (shared chapter-trail.ts, in the
// entry with the goal card), the summary's "Still out there" line, and the card's CSS. 1840KB
// measured on top of #779. First paint 333KB, unchanged. 2KB of slack.
// 1842 -> 1859 for camp free play (#785): 1857KB measured. Fetch's aiming and
// shared presentation, the camp band, treasure inspection, keyboard navigation,
// and their styling add about 15KB, mostly in the lazy room/camp chunks. Existing
// paintings are reused; no dependency was added. Keep 2KB of total slack.
// 1859 -> 1869 on 2026-11-16 for friend personalities and tent interiors:
// 1867KB measured. About 10KB of lazy camp code draws the personal room, reuses
// kit saves for its shelf, and schedules friends' social/music reactions through
// existing movement. First paint remains 335KB (18 chunks); no dependency or
// raster asset was added. Keep 2KB of total slack.
// 1869 -> 1886 for the Riftlight mini-game overhaul (#788): 1883KB measured
// both locally and in Linux CI (run 43964127080). The new throw/crossing/carry
// boards, their shared rules, outcome rendering, and restored cast presentation
// are an explicit feature cost, with no new dependency. The first-paint graph
// remains 18 chunks at 336KB under its unchanged 336KB cap. Keep 3KB of slack.
// 1886 -> 1910 for the Field Guide trivia quiz (docs/trivia.md): 1907KB
// measured. The quiz screen, its round and offline-queue stores and the shared
// trivia rules ride in the adventure book's lazy chunks; the 311 questions are
// fetched content (content/trivia/), never bundled. No new dependency, and the
// first-paint graph is unchanged at 336KB under its 336KB cap. Keep 3KB of slack.
// 1910 -> 1919 for Gemfall alongside the trivia quiz: 1916KB measured.
// Adds deliberate support/effort controls and weighted team hauling, reusing
// the crossing and carry renderer. No new dependency; first paint stays 336KB.
// 1919 -> 1923 for padding-aware NPC/prop sizing and shared load rigging.
// Measured total 1922KB, with first paint still 336KB and 1KB of total slack.
// 1923 -> 1938 for Camp Games' shell (#803): 1936KB measured, against 1922KB on
// its base. The picker, the shared round controls and the #802 catalog, which
// nothing had bundled before, all in the lazy Camp chunk and a new Games chunk.
// The pictures are existing painted icons; first paint stays 336KB. 2KB of slack.
const TOTAL_BUDGET_KB = 1938;

function kb(bytes: number): number {
  return Math.round(bytes / 1024);
}

const bundleDir = path.join(DIST, "bundle");
if (!fs.existsSync(bundleDir)) {
  console.error("No build to measure. Run `npm run build` first.");
  process.exit(2);
}

/** Source maps are not shipped to a browser unless somebody opens devtools. */
const chunks = fs
  .readdirSync(bundleDir)
  .filter((name) => name.endsWith(".js"))
  .map((name) => ({ name, bytes: fs.statSync(path.join(bundleDir, name)).size }));

const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
const entryName = /src="\/bundle\/([^"]+)"/.exec(html)?.[1];
const entry = chunks.find((chunk) => chunk.name === entryName);

if (!entry) {
  console.error(`index.html points at "${entryName ?? "nothing"}", which is not in the bundle.`);
  process.exit(1);
}

/**
 * The entry and everything it imports before it can run.
 *
 * Read from the chunks themselves rather than from the `modulepreload` links
 * in index.html: the links are an optimisation Vite adds and a config line can
 * remove, while a static `import` in the entry is fetched either way. The
 * links are folded in too, since a preloaded chunk is fetched up front even
 * if nothing imports it. Dynamic `import("./x.js")` is the one form this
 * deliberately skips — that is the lazy half.
 */
const byName = new Map(chunks.map((chunk) => [chunk.name, chunk]));
const STATIC_IMPORT = /(?:^|[;}\n])\s*import\s*(?:[\w$\s{},*]*?from\s*)?["']\.\/([^"']+\.js)["']/g;
const firstPaint = new Set<string>();
const pending = [
  entry.name,
  ...[...html.matchAll(/rel="modulepreload"[^>]*href="\/bundle\/([^"]+\.js)"/g)].map((match) => match[1] ?? ""),
];
for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
  if (firstPaint.has(name) || !byName.has(name)) continue;
  firstPaint.add(name);
  const code = fs.readFileSync(path.join(bundleDir, name), "utf8");
  for (const match of code.matchAll(STATIC_IMPORT)) if (match[1]) pending.push(match[1]);
}
const firstPaintChunks = [...firstPaint].map((name) => byName.get(name)!).sort((a, b) => b.bytes - a.bytes);
const firstPaintBytes = firstPaintChunks.reduce((sum, chunk) => sum + chunk.bytes, 0);

const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
const biggest = [...chunks].sort((a, b) => b.bytes - a.bytes).slice(0, 5);

console.log(`first paint ${String(kb(firstPaintBytes))}KB / ${String(FIRST_PAINT_BUDGET_KB)}KB   ` +
  `total ${String(kb(total))}KB / ${String(TOTAL_BUDGET_KB)}KB   (${String(chunks.length)} chunks)`);
console.log(`first paint (${String(firstPaintChunks.length)} chunks):`);
for (const chunk of firstPaintChunks) {
  console.log(`  ${chunk.name}: ${String(kb(chunk.bytes))}KB${chunk === entry ? "  (entry)" : ""}`);
}
console.log("largest overall:");
for (const chunk of biggest) console.log(`  ${chunk.name}: ${String(kb(chunk.bytes))}KB`);

const problems: string[] = [];
if (kb(firstPaintBytes) > FIRST_PAINT_BUDGET_KB) {
  problems.push(
    `the first paint is ${String(kb(firstPaintBytes))}KB, over its ${String(FIRST_PAINT_BUDGET_KB)}KB budget — ` +
      "something that used to be lazy probably is not any more (look for a static import of a module a " +
      "lazy chunk owns, or of a barrel that re-exports one)",
  );
}
if (kb(total) > TOTAL_BUDGET_KB) {
  problems.push(`the whole payload is ${String(kb(total))}KB, over its ${String(TOTAL_BUDGET_KB)}KB budget`);
}

if (problems.length > 0) {
  console.error("\nperf: payload over budget —");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
