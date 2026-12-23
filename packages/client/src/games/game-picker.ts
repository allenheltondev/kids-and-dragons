/**
 * The Camp Games shell (#803, epic #801): the shared way every camp game
 * declares itself, and the small state machine the Camp tray in the adventure
 * book (/journal) drives to open the picker, start a game, replay it and exit
 * back to the same book context.
 *
 * Everything here is pure: no fetch, no storage, no writes. `gameAvailability`
 * reads the spoiler-safe catalog of #802 (`camp-game-catalog.ts`) and never
 * mutates it; `gameShellReduce` is a plain reducer, so the shell can land
 * before any real game does — the tests drive it with a sample game.
 *
 * The four games, in the picker's order:
 *
 *   - **Hide-and-seek** — needs one visited setting and one friend.
 *   - **Who am I?** — needs two creatures the household has met.
 *   - **What's missing?** — needs one camp piece of the crew's.
 *   - **Concentration** — needs three distinct pictures (the catalog's own
 *     picture pool when it has one, else the creatures' and friends'
 *     pictures).
 *
 * A game that is not finished yet is hidden in production and shown with a
 * kind word everywhere else; a game whose art is not on the phone yet says so
 * only when the phone is offline. Every message is written for a child and
 * names no undiscovered creature, place or piece — eligibility comes from the
 * catalog alone, and the words never leak what is not in it.
 */

/** The stable id of a camp game, in `CAMP_GAMES` order. */
export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

/** One game as the picker declares it: a name, a line of invitation, a picture. */
export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  /** Site-absolute picture of the game, from the asset store. */
  art: string;
}

/**
 * The four camp games, in the order the picker shows them. The art is painted
 * story-prop art already in the store; a game's own key art replaces it
 * through its art issue without touching this list's shape.
 */
export const CAMP_GAMES: CampGame[] = [
  {
    id: "hide-and-seek",
    title: "Hide-and-seek",
    blurb: "A friend hides somewhere at camp. Can you find them?",
    art: "/assets/story-props/prop_tall_grass.webp",
  },
  {
    id: "who-am-i",
    title: "Who am I?",
    blurb: "Guess the creature from its clues, one clue at a time.",
    art: "/assets/story-props/prop_word_scroll.webp",
  },
  {
    id: "whats-missing",
    title: "What's missing?",
    blurb: "One camp treasure has wandered off. Which one?",
    art: "/assets/story-props/prop_empty_bowl.webp",
  },
  {
    id: "concentration",
    title: "Concentration",
    blurb: "Turn over two cards at a time and find the pairs.",
    art: "/assets/story-props/prop_playing_card.webp",
  },
];

/** One entry of the catalog a game reads: something the household has met. */
export interface GameCatalogEntry {
  id: string;
  name: string;
  art?: string | null;
}

/**
 * The catalog `gameAvailability` reads: the #802 shape, structurally. Every
 * pool is optional so an old or partial save (or a fixture) reads as empty
 * rather than failing; `pictures` in particular may be absent, and the
 * picture games then fall back to the creatures' and friends' pictures.
 */
export interface GameAvailabilityCatalog {
  creatures?: readonly GameCatalogEntry[];
  settings?: readonly GameCatalogEntry[];
  friends?: readonly GameCatalogEntry[];
  campPieces?: readonly GameCatalogEntry[];
  pictures?: readonly GameCatalogEntry[];
  buddy?: GameCatalogEntry | null;
}

/** Why a game can or cannot start. */
export type GameAvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface GameAvailabilityOptions {
  /**
   * Which games are finished: a list of finished ids, or a per-game record
   * where `false` means not finished. Absent: every game counts as finished.
   */
  finished?: readonly string[] | Readonly<Record<string, boolean>>;
  /** `true` in the production build: unfinished games are omitted entirely. */
  production?: boolean;
  /** `true` when the phone has no signal: download state matters. */
  offline?: boolean;
  /** Per-game download state; `downloaded[id] === false` means not on the phone. */
  downloaded?: Readonly<Record<string, boolean>>;
}

/** A game with its availability for this catalog and these options. */
export interface GameAvailability extends CampGame {
  available: boolean;
  reason: GameAvailabilityReason;
  /** Kid-friendly words for why not, or "" when the game is ready. */
  message: string;
}

const asEntries = (value: unknown): readonly GameCatalogEntry[] => (Array.isArray(value) ? (value as GameCatalogEntry[]) : []);

/** Distinct pictures in a pool: two entries sharing one image count once. */
function distinctPictures(entries: readonly GameCatalogEntry[]): number {
  const seen = new Set<string>();
  for (const entry of entries) {
    const art = entry && typeof entry.art === "string" && entry.art.length > 0 ? entry.art : null;
    if (art) seen.add(art);
  }
  return seen.size;
}

/** Whether the household's own finds are enough for this game. */
function discoveriesMet(id: CampGameId, catalog: GameAvailabilityCatalog): boolean {
  const creatures = asEntries(catalog.creatures);
  const settings = asEntries(catalog.settings);
  const friends = asEntries(catalog.friends);
  const campPieces = asEntries(catalog.campPieces);
  switch (id) {
    case "hide-and-seek":
      return settings.length >= 1 && friends.length >= 1;
    case "who-am-i":
      return creatures.length >= 2;
    case "whats-missing":
      return campPieces.length >= 1;
    case "concentration": {
      const pictures = asEntries(catalog.pictures);
      // The catalog's own pool when it has one; else the creatures' and
      // friends' pictures (an old save has no `pictures` field at all).
      const pool = pictures.length > 0 ? pictures : [...creatures, ...friends];
      return distinctPictures(pool) >= 3;
    }
  }
}

function isFinished(id: CampGameId, finished: GameAvailabilityOptions["finished"]): boolean {
  if (finished === undefined) return true;
  if (Array.isArray(finished)) return (finished as readonly string[]).includes(id);
  return (finished as Readonly<Record<string, boolean>>)[id] !== false;
}

/**
 * The words a child reads when a game cannot start. They name the game and
 * what it needs in everyday words, and never name a creature, place or piece
 * the household has not found — the pools above decide eligibility, and these
 * words stay the same whatever the catalog holds.
 */
const DISCOVERY_MESSAGES: Record<CampGameId, string> = {
  "hide-and-seek": "Hide-and-seek needs a friend to hide with and a place you have been. Go adventuring, then come back!",
  "who-am-i": "Who am I? needs two creatures you have met. Go adventuring to meet more!",
  "whats-missing": "What's missing? needs a treasure in your camp first. Find one on an adventure!",
  concentration: "Concentration needs three pictures you have found. Go adventuring to find more!",
};

function messageFor(game: CampGame, reason: GameAvailabilityReason): string {
  switch (reason) {
    case "ready":
      return "";
    case "unfinished":
      return `${game.title} is still being built. Check back soon!`;
    case "needs-download":
      return `${game.title} has not finished downloading. When your phone is back online, it will be ready to play!`;
    case "needs-discoveries":
      return DISCOVERY_MESSAGES[game.id];
  }
}

/**
 * Every game with its availability for this catalog, in `CAMP_GAMES` order.
 *
 * Reasons, most blocking first: `unfinished` (hidden when `production` is
 * true, shown with a kind word otherwise), `needs-download` (only when
 * `offline` is true and `downloaded[id]` is exactly false), `needs-discoveries`
 * (the household's finds do not meet the game's minimum yet), `ready`.
 * `available` is true exactly when the reason is `ready`.
 *
 * Pure: the catalog is read, never mutated, and nothing is fetched or written.
 */
export function gameAvailability(
  catalog: GameAvailabilityCatalog | null | undefined,
  options: GameAvailabilityOptions = {},
): GameAvailability[] {
  const pools: GameAvailabilityCatalog = catalog ?? {};
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    const finished = isFinished(game.id, options.finished);
    if (!finished && options.production === true) continue;
    let reason: GameAvailabilityReason;
    if (!finished) reason = "unfinished";
    else if (options.offline === true && options.downloaded?.[game.id] === false) reason = "needs-download";
    else if (!discoveriesMet(game.id, pools)) reason = "needs-discoveries";
    else reason = "ready";
    out.push({ ...game, available: reason === "ready", reason, message: messageFor(game, reason) });
  }
  return out;
}

/** Who is playing, and with which crew: the book context a game runs in. */
export interface GameShellContext {
  heroId: string | null;
  crewId: string | null;
}

/** What screen the shell is on. */
export type GameShellScreen = "camp" | "picker" | "playing";

export interface GameShellState {
  screen: GameShellScreen;
  /** The game chosen, or null before any start. */
  gameId: CampGameId | null;
  /** The round of the current game, 1-based; 0 before any start. */
  round: number;
  /** The book context, preserved across every navigation. */
  context: GameShellContext;
  /** Ids of round actions still waiting (queued on the phone, say). */
  pending: string[];
  /** The kid-friendly notice shown in the picker, or "". */
  message: string;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: GameAvailability }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameShellContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

/** The shell at rest in Camp, in the given book context (nulls when absent). */
export function initialGameShell(context: Partial<GameShellContext> = {}): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { heroId: context.heroId ?? null, crewId: context.crewId ?? null },
    pending: [],
    message: "",
  };
}

const normalized = (context: Partial<GameShellContext>): GameShellContext => ({
  heroId: context.heroId ?? null,
  crewId: context.crewId ?? null,
});

/**
 * One step of the shell. Pure: the state going in is never mutated, and a
 * step that changes nothing returns the very same state object.
 *
 * - `open-picker` opens the picker from Camp (a fresh picker clears any old
 *   notice); anywhere else it is a no-op.
 * - `start` with an available game begins a round: screen `playing`, the
 *   game's id, round 1 (or the next round when the same game is already
 *   loaded), pending actions and notice cleared. A repeated start of the game
 *   already being played is a no-op, so a double tap costs nothing. Starting
 *   an unavailable game stays in the picker with that game's message.
 * - `replay` begins the next round of the game being played (pending cleared);
 *   anywhere else it is a no-op.
 * - `back` walks playing → picker → camp, preserving the context; from Camp
 *   it is a no-op.
 * - `exit` leaves the games for Camp: game, round, pending and notice cleared,
 *   context preserved.
 * - `crew-changed` carries the new book context: mid-round it returns to the
 *   picker (the round cannot continue with another crew's finds), and pending
 *   actions and the notice are cleared.
 * - `pending` / `pending-done` add and resolve a waiting round action.
 */
export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? { ...state, screen: "picker", message: "" } : state;
    case "start": {
      const game = action.availability;
      // A repeated start of the game already being played changes nothing.
      if (state.screen === "playing" && state.gameId === game.id) return state;
      if (!game.available) return { ...state, screen: "picker", message: game.message };
      return {
        ...state,
        screen: "playing",
        gameId: game.id,
        round: state.gameId === game.id ? state.round + 1 : 1,
        pending: [],
        message: "",
      };
    }
    case "replay":
      if (state.screen !== "playing") return state;
      return { ...state, round: state.round + 1, pending: [], message: "" };
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker" };
      if (state.screen === "picker") return { ...state, screen: "camp" };
      return state;
    case "exit":
      return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: "" };
    case "crew-changed":
      return {
        ...state,
        screen: state.screen === "playing" ? "picker" : state.screen,
        context: normalized(action.context),
        pending: [],
        message: "",
      };
    case "pending":
      return state.pending.includes(action.id) ? state : { ...state, pending: [...state.pending, action.id] };
    case "pending-done":
      return state.pending.includes(action.id)
        ? { ...state, pending: state.pending.filter((id) => id !== action.id) }
        : state;
  }
}
