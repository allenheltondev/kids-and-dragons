/**
 * Hide and Seek for two, on one phone (#807, epic #801).
 *
 * One child picks a friend and a hiding spot in private, then hands the phone
 * over for the other to search. The search is the solo round (#806), started
 * with the picker's choice: the same taps, gentle misses and hints.
 *
 *   picker → preview → handoff → searching → found → swap → picker …
 *
 * The state holds the answer, so whatever a screen says, marks or offers comes
 * from the two views, never from the state:
 *
 *   - `pickerView` is open only while the picker has the phone. From the
 *     handoff on there is nothing in it.
 *   - `passSeekerView` is a neutral cover until the seeker taps Ready, then
 *     what a solo seeker sees. It has no spot, marker or selection in it until
 *     the second hint or the find gives the spot away.
 *
 * Once a seeker has searched, nothing leads back to the picker with the answer
 * still picked. Back from the search only covers it, and goes no further.
 * Leaving and swapping both forget the choice. A saved game holds the answer
 * only while the search is on screen: saved at any other time, it comes back
 * as a game that was left.
 *
 * Pure: a state in, a state out. A move that does not apply returns the very
 * state it was given, so a caller can tell that nothing happened. Nothing is
 * stored, fetched or sent from here, and the real camp is never touched.
 */

import type { CatalogEntry } from "./game-picker";
import {
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
} from "./hide-and-seek";
import type { HidingSpot } from "./hiding-spots";

export type PassAndPlayPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";

export interface PassAndPlayState {
  phase: PassAndPlayPhase;
  /** Who hides this round, and who looks. `swapRoles` trades them. */
  pickerName: string;
  seekerName: string;
  /** The place to hide in. Null only in a game restored as left. */
  setting: CatalogEntry | null;
  friends: readonly CatalogEntry[];
  spots: readonly HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  /** The solo round, from the first Ready on. It waits under the cover when the seeker steps back. */
  round: HideAndSeekState | null;
  /** The phone's own settings, handed to each round as a solo one gets them. */
  reducedMotion: boolean;
  soundOff: boolean;
}

export interface PassAndPlayInput {
  setting: CatalogEntry;
  friends: readonly CatalogEntry[];
  /** The authored spots of `setting` (#805). */
  spots: readonly HidingSpot[];
  pickerName?: string;
  seekerName?: string;
  reducedMotion?: boolean;
  soundOff?: boolean;
}

export function createPassAndPlay(input: PassAndPlayInput): PassAndPlayState {
  return {
    phase: "picker",
    // Named for the player, not the role: the names trade places when the roles do.
    pickerName: input.pickerName?.trim() || "Player 1",
    seekerName: input.seekerName?.trim() || "Player 2",
    setting: input.setting,
    friends: input.friends,
    spots: input.spots,
    chosenFriendId: null,
    chosenSpotId: null,
    round: null,
    reducedMotion: input.reducedMotion ?? false,
    soundOff: input.soundOff ?? false,
  };
}

// ---------------------------------------------------------------------------
// The picker, in private
// ---------------------------------------------------------------------------

export function pickFriend(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.friends.some((friend) => friend.id === id)) return state;
  return { ...state, chosenFriendId: id };
}

export function pickSpot(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.spots.some((spot) => spot.id === id)) return state;
  return { ...state, chosenSpotId: id };
}

/** The picked friend and spot themselves, each null while it is not picked. */
function picks(state: PassAndPlayState): { friend: CatalogEntry | null; spot: HidingSpot | null } {
  return {
    friend: state.friends.find((friend) => friend.id === state.chosenFriendId) ?? null,
    spot: state.spots.find((spot) => spot.id === state.chosenSpotId) ?? null,
  };
}

/** Look at the friend in their hiding spot before handing over. Needs both picks. */
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  const { friend, spot } = picks(state);
  return state.phase === "picker" && friend && spot ? { ...state, phase: "preview" } : state;
}

/** The picker is happy with the choice: put the cover up. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "preview" ? { ...state, phase: "handoff" } : state;
}

export interface PickerView {
  phase: PassAndPlayPhase;
  pickerName: string;
  message: string;
  setting: CatalogEntry | null;
  friends: readonly CatalogEntry[];
  spots: readonly HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  /** The picks themselves, for the preview to draw. */
  friend: CatalogEntry | null;
  spot: HidingSpot | null;
  canPreview: boolean;
}

/** What the picker sees, for the picker's eyes only. Empty once the cover is up. */
export function pickerView(state: PassAndPlayState): PickerView {
  const { phase, pickerName } = state;
  if (phase !== "picker" && phase !== "preview") {
    return {
      phase, pickerName, message: "", setting: null, friends: [], spots: [],
      chosenFriendId: null, chosenSpotId: null, friend: null, spot: null, canPreview: false,
    };
  }
  const { friend, spot } = picks(state);
  return {
    phase,
    pickerName,
    message: phase === "preview" && friend && spot
      ? `${friend.name} will hide by ${spot.label}. Only ${pickerName} should see this!`
      : `${pickerName}, pick a friend and a place to hide them.`,
    setting: state.setting,
    friends: state.friends,
    spots: state.spots,
    chosenFriendId: state.chosenFriendId,
    chosenSpotId: state.chosenSpotId,
    friend,
    spot,
    canPreview: phase === "picker" && friend !== null && spot !== null,
  };
}

// ---------------------------------------------------------------------------
// The seeker
// ---------------------------------------------------------------------------

/** The seeker has the phone: start the search, or go back to the one under the cover. */
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  if (state.round) return { ...state, phase: "searching" };
  const { setting, reducedMotion, soundOff } = state;
  const started = startHideAndSeek({ setting, ...picks(state), reducedMotion, soundOff });
  return started.ok ? { ...state, phase: "searching", round: started.state } : state;
}

/** Make a solo move, and follow the round to wherever it leads. */
function play(state: PassAndPlayState, move: (round: HideAndSeekState) => HideAndSeekState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = move(state.round);
  return round === state.round ? state : { ...state, round, phase: round.phase };
}

/** A tap on the painting, in its own coordinates (0..1), as in a solo round. */
export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  return play(state, (round) => tapHideAndSeek(round, tap));
}

export function passHint(state: PassAndPlayState): PassAndPlayState {
  return play(state, requestHint);
}

/** The phone turned. Only where the painting is drawn changes: never the spot, the phase or the cover. */
export function passResize(state: PassAndPlayState, viewport: { width: number; height: number }): PassAndPlayState {
  return state.round ? { ...state, round: resizeHideAndSeek(state.round, viewport) } : state;
}

/** The solo round while the seeker can see it. Under the cover there is nothing to show, or to save. */
function roundOnScreen(state: PassAndPlayState): HideAndSeekState | null {
  return state.phase === "searching" || state.phase === "found" ? state.round : null;
}

function coverMessage({ phase, pickerName, seekerName }: PassAndPlayState): string {
  switch (phase) {
    case "picker":
    case "preview":
      return `${pickerName} is hiding a friend. No peeking!`;
    case "handoff":
      return `Pass the phone to ${seekerName}. ${seekerName}, tap Ready when you have it.`;
    default:
      return "";
  }
}

export interface PassSeekerView {
  phase: PassAndPlayPhase;
  seekerName: string;
  message: string;
  /** Null, like the friend, while the cover is up. */
  setting: CatalogEntry | null;
  friend: CatalogEntry | null;
  misses: number;
  hintLevel: number;
  hintArea: string | null;
  revealedSpot: HidingSpot | null;
  canSwapRoles: boolean;
}

/** What the seeker sees: the cover, which is the same whatever was picked, or the solo seeker's own view. */
export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const { phase, seekerName } = state;
  const round = roundOnScreen(state);
  if (!round) {
    return {
      phase, seekerName, message: coverMessage(state), setting: null, friend: null,
      misses: 0, hintLevel: 0, hintArea: null, revealedSpot: null, canSwapRoles: false,
    };
  }
  const { feedback: message, setting, friend, misses, hintLevel, hintArea, revealedSpot } = seekerView(round);
  return {
    phase, seekerName, message, setting, friend,
    misses, hintLevel, hintArea, revealedSpot, canSwapRoles: phase === "found",
  };
}

// ---------------------------------------------------------------------------
// Back, leaving and swapping
// ---------------------------------------------------------------------------

/** One step back. From the picker, the find or a cover over a search there is none: leaving is `passExit`. */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  switch (state.phase) {
    case "preview":
      return { ...state, phase: "picker" };
    case "handoff":
      // With a search under it the seeker has the phone, and two steps back would show them the answer.
      return state.round ? state : { ...state, phase: "picker" };
    case "searching":
      return { ...state, phase: "handoff" };
    default:
      return state;
  }
}

function forgetAnswer(state: PassAndPlayState): PassAndPlayState {
  return { ...state, chosenFriendId: null, chosenSpotId: null, round: null };
}

/** Leave the game. Playing again starts from `createPassAndPlay`. */
export function passExit(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "exited" ? state : { ...forgetAnswer(state), phase: "exited" };
}

/** The friend is found: the seeker hides next, with nothing picked yet. */
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  const { pickerName, seekerName } = state;
  return { ...forgetAnswer(state), phase: "picker", pickerName: seekerName, seekerName: pickerName };
}

// ---------------------------------------------------------------------------
// Across a reload
// ---------------------------------------------------------------------------

/** Raise when the saved shape changes: a string saved by an older build is then dropped, not misread. */
const SAVE_VERSION = 1;

/**
 * The game as a string. A search or a find on screen is saved whole. Anything
 * else is saved as who was playing and no more: not what was picked, nor the
 * lists it was picked from.
 */
export function serializePassAndPlay(state: PassAndPlayState): string {
  const { pickerName, seekerName, friends, spots } = state;
  const round = roundOnScreen(state);
  return JSON.stringify({ version: SAVE_VERSION, pickerName, seekerName, ...(round ? { friends, spots, round } : {}) });
}

type Unknown = Record<string, unknown>;

const isRecord = (value: unknown): value is Unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isEntry = (value: unknown): value is CatalogEntry =>
  isRecord(value) && isText(value["id"]) && isText(value["name"]) && typeof (value["art"] ?? "") === "string";
const isSpot = (value: unknown): value is HidingSpot =>
  isRecord(value) && [value["id"], value["label"], value["area"]].every(isText) &&
  [value["x"], value["y"], value["occlusion"], value["tapRadius"]].every(Number.isFinite);
const isListOf = <T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(isItem);

/** A saved round, restarted by the solo rules and put back where it was. The page measures its own viewport again. */
function readRound(value: unknown): HideAndSeekState | null {
  if (!isRecord(value)) return null;
  const { setting, friend, spot, phase, misses, hintLevel, feedback, reducedMotion, soundOff } = value;
  if (!isEntry(setting) || !isEntry(friend) || !isSpot(spot)) return null;
  if (phase !== "searching" && phase !== "found") return null;
  if (typeof misses !== "number" || !Number.isInteger(misses) || misses < 0) return null;
  if (hintLevel !== 0 && hintLevel !== 1 && hintLevel !== 2) return null;
  if (typeof feedback !== "string") return null;
  const started = startHideAndSeek({
    setting, friend, spot, reducedMotion: reducedMotion === true, soundOff: soundOff === true,
  });
  return started.ok ? { ...started.state, phase, misses, hintLevel, feedback } : null;
}

function parse(json: string | null): unknown {
  try {
    return JSON.parse(json ?? "null");
  } catch {
    return null;
  }
}

/**
 * The game a string was saved from, or null when it is not one of ours. One
 * saved with no search on screen comes back `exited`, with nothing picked: its
 * names are all that is left to start again from.
 */
export function restorePassAndPlay(json: string | null): PassAndPlayState | null {
  const saved = parse(json);
  if (!isRecord(saved) || saved["version"] !== SAVE_VERSION) return null;
  const { pickerName, seekerName, friends, spots } = saved;
  if (!isText(pickerName) || !isText(seekerName)) return null;
  const exited: PassAndPlayState = {
    phase: "exited", pickerName, seekerName, setting: null, friends: [], spots: [],
    chosenFriendId: null, chosenSpotId: null, round: null, reducedMotion: false, soundOff: false,
  };
  if (saved["round"] === undefined) return exited;
  const round = readRound(saved["round"]);
  if (!round || !isListOf(friends, isEntry) || !isListOf(spots, isSpot)) return null;
  const { phase, setting, friend, spot, reducedMotion, soundOff } = round;
  return {
    ...exited, phase, setting, friends, spots,
    chosenFriendId: friend.id, chosenSpotId: spot.id, round, reducedMotion, soundOff,
  };
}
