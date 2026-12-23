/**
 * @kad/shared — the contract between client and server.
 *
 * Types are the coordination surface: the server owns authority, the client
 * owns presentation, and both agree here. Engine logic lives here too so that
 * dice and rules resolution have exactly one implementation, running on the
 * server (spec §"Server-authoritative") and available to the client for
 * previewing what a change *would* do.
 */

export * from "./types/domain.js";
export * from "./types/chapter.js";
export * from "./types/campaign-graph.js";
export * from "./types/buffs.js";
export * from "./types/state.js";
export * from "./types/protocol.js";
export * from "./types/world.js";
export * from "./types/matchups.js";
export * from "./types/camp.js";
export * from "./types/look.js";
export * from "./types/trivia.js";

export * from "./rules.js";
export * from "./character.js";
export * from "./class-place.js";
export * from "./deeds.js";
export * from "./tokens.js";
export * from "./claim.js";
export * from "./player-colors.js";
export * from "./migrate.js";
export * from "./field-guide-record.js";
export * from "./camp-record.js";
export * from "./camp-shop.js";
export * from "./camp-edit.js";
export * from "./camp-friends.js";
export * from "./camp-games-catalog.js";
export * from "./camp-book.js";
export * from "./hero-look.js";
export * from "./look-unlocks.js";
export * from "./kid-profile.js";
export * from "./trivia.js";
export * from "./crews.js";
export * from "./dice.js";
export * from "./inventory.js";
export * from "./bestiary.js";
export * from "./matchups.js";
export * from "./field-guide.js";
export * from "./discoveries.js";
export * from "./chapter-graph.js";
export * from "./scene-exits.js";
export * from "./chapter-pacing.js";
export * from "./chapter-goal.js";
export * from "./chapter-trail.js";
export * from "./choice-ahead.js";
export * from "./chapter-preface.js";
export * from "./session-timing.js";
export * from "./play-timing.js";
export * from "./timing-trends.js";
export * from "./story-plates.js";
export * from "./story-so-far.js";
export * from "./narration.js";
export * from "./voice-clips.js";
export * from "./routes.js";
export * from "./play-shape.js";
export * from "./campaign-graph.js";
export * from "./journey.js";
export * from "./rifts.js";
export * from "./rift-actions.js";
export * from "./campaign-graph-lint.js";
export * from "./graph-proof.js";
export * from "./campaign-prerequisites.js";
export * from "./practice.js";
export * from "./world-state.js";
export * from "./buffs.js";
export * from "./chapter-map.js";
export * from "./grid.js";
export * from "./encounter.js";
export * from "./environment.js";
export * from "./engine.js";
export * from "./seats.js";
export * from "./away.js";
export * from "./prompt-for.js";
export * from "./push.js";
export * from "./spectators.js";
export * from "./enemy-ai.js";
export * from "./combat-threats.js";
export * from "./combat-intent.js";
export * from "./balance.js";
export * from "./playtest.js";
export * from "./speak.js";
export * from "./spoken-names.js";
export * from "./help.js";
export * from "./preview.js";
export * from "./visitors.js";
export * from "./room-channel-path.js";
export * from "./names.js";
export * from "./interactions.js";
export * from "./relay.js";
export * from "./figure-size.js";
export * from "./error-report.js";

export * from "./teamwork.js";
export * from "./skill-games.js";
export * from "./camp-play.js";
export * from "./riftlight-games.js";

export * from "./gemfall-games.js";
