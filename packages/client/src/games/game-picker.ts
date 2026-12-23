/** Camp Games picker + shared round shell (#803). Pure: no fetch, no writes. */
export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";
export interface CatalogEntry { id: string; name: string; art: string | null }
export interface GameCatalog {
  creatures?: CatalogEntry[]; settings?: CatalogEntry[]; friends?: CatalogEntry[];
  campPieces?: CatalogEntry[]; pictures?: CatalogEntry[]; buddy?: CatalogEntry | null;
}
export interface CampGame { id: CampGameId; title: string; blurb: string; art: string }
export const CAMP_GAMES: CampGame[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find your buddy hiding in a place you know.", art: "/assets/biomes/enchanted_woods/portrait.webp" },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from its clues.", art: "/assets/entities/bone_crawler/portrait.webp" },
  { id: "whats-missing", title: "What's Missing?", blurb: "Spot what changed around camp.", art: "/assets/biomes/sunward_fields/portrait.webp" },
  { id: "concentration", title: "Creature Concentration", blurb: "Flip cards and match the pictures.", art: "/assets/entities/embermoth/portrait.webp" },
];
export type GameAvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";
export interface GameAvailability extends CampGame { available: boolean; reason: GameAvailabilityReason; message: string }
export interface AvailabilityOptions {
  finished?: Partial<Record<CampGameId, boolean>>;
  production?: boolean;
  offline?: boolean;
  downloaded?: Partial<Record<CampGameId, boolean>>;
}
const distinctArt = (xs: CatalogEntry[] = []) => new Set(xs.map((x) => x.art).filter(Boolean)).size;
function discoveries(catalog: GameCatalog, id: CampGameId): { ok: boolean; message: string } {
  switch (id) {
    case "hide-and-seek":
      return (catalog.settings?.length ?? 0) >= 1 && (catalog.friends?.length ?? 0) >= 1
        ? { ok: true, message: "Ready to play!" }
        : { ok: false, message: "Visit a place and make a friend first, then come back to play." };
    case "who-am-i":
      return (catalog.creatures?.length ?? 0) >= 2
        ? { ok: true, message: "Ready to play!" }
        : { ok: false, message: "Discover two creatures first, then come back to play." };
    case "whats-missing":
      return (catalog.campPieces?.length ?? 0) >= 1
        ? { ok: true, message: "Ready to play!" }
        : { ok: false, message: "Put something in your camp first, then come back to play." };
    case "concentration": {
      const pool = catalog.pictures?.length ? catalog.pictures : [...(catalog.creatures ?? []), ...(catalog.friends ?? [])];
      return distinctArt(pool) >= 3
        ? { ok: true, message: "Ready to play!" }
        : { ok: false, message: "Discover a few more pictures first, then come back to play." };
    }
  }
}
export function gameAvailability(catalog: GameCatalog = {}, options: AvailabilityOptions = {}): GameAvailability[] {
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    const finished = options.finished?.[game.id] !== false;
    if (!finished) {
      if (options.production) continue; // hide unfinished games in production
      out.push({ ...game, available: false, reason: "unfinished", message: "This game is still being made." });
      continue;
    }
    const d = discoveries(catalog ?? {}, game.id);
    if (!d.ok) { out.push({ ...game, available: false, reason: "needs-discoveries", message: d.message }); continue; }
    if (options.offline && options.downloaded?.[game.id] === false) {
      out.push({ ...game, available: false, reason: "needs-download", message: "This game needs a download first. Ask a grown-up to connect to the internet." });
      continue;
    }
    out.push({ ...game, available: true, reason: "ready", message: d.message });
  }
  return out;
}
export interface ShellContext { heroId: string | null; crewId: string | null }
export interface GameShellState {
  screen: "camp" | "picker" | "playing"; gameId: CampGameId | null; round: number;
  context: ShellContext; pending: string[]; message: string | null;
}
export function initialGameShell(context: ShellContext = { heroId: null, crewId: null }): GameShellState {
  return { screen: "camp", gameId: null, round: 0, context: { ...context }, pending: [], message: null };
}
export type GameShellAction =
  | { type: "open-picker" } | { type: "back" } | { type: "exit" } | { type: "replay" }
  | { type: "start"; availability: GameAvailability }
  | { type: "crew-changed"; context: ShellContext }
  | { type: "pending"; id: string } | { type: "pending-done"; id: string };
export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "playing" ? state : { ...state, screen: "picker", message: null };
    case "start": {
      if (state.screen === "playing" && state.gameId === action.availability.id) return state; // repeated start: no-op
      if (!action.availability.available)
        return { ...state, screen: "picker", gameId: null, pending: [], message: action.availability.message };
      return { ...state, screen: "playing", gameId: action.availability.id, round: state.round + 1, pending: [], message: null };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [], message: null } : state;
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, pending: [], message: null };
      return { ...state, screen: "camp", gameId: null, pending: [], message: null };
    case "exit":
      return { ...state, screen: "camp", gameId: null, pending: [], message: null };
    case "crew-changed":
      return { ...state, context: { ...action.context }, screen: state.screen === "camp" ? "camp" : "picker", gameId: null, pending: [], message: null };
    case "pending":
      return state.screen === "playing" && !state.pending.includes(action.id)
        ? { ...state, pending: [...state.pending, action.id] } : state;
    case "pending-done":
      return { ...state, pending: state.pending.filter((p) => p !== action.id) };
  }
}
