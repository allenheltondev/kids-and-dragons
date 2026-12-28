/**
 * Pass-and-play Hide and Seek (#807, epic #801): one child picks a friend and
 * a hiding spot, hands over the same phone, and the other child searches.
 *
 * Pure state around the solo round (#806), which still owns the search: from
 * Ready on, every tap and hint goes to `round` by solo's rules. What this adds
 * is who may see what. The state always knows the answer, so a screen draws
 * the pick and the search from these two views, never from the state:
 *
 *   - `pickerView`, for the picker while they hold the phone (`picker` and
 *     `preview`). From the handoff on it is empty, so no marker, focused
 *     button or highlighted choice is left for a screen to draw.
 *   - `passSeekerView`, for the seeker. Until they tap Ready it is a cover
 *     that says whose turn it is and nothing else: no place, friend or spot.
 *     After that it is solo's own spoiler-safe view.
 *
 * Once the cover is up, anyone may be holding the phone. So every way off it
 * but Ready (Back, exit, a reload) forgets the pick instead of showing it.
 *
 * Nothing here stores or sends anything, or touches the real camp. A step that
 * does not apply right now returns the state it was given.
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
  pickerName: string;
  seekerName: string;
  /** Where they are playing; null only once the game is over (`exited`). */
  setting: CatalogEntry | null;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  /** The solo round, from Ready on. It waits under the cover when the seeker steps back. */
  round: HideAndSeekState | null;
  /** Both are the solo round's own settings, kept here until it starts. */
  reducedMotion: boolean;
  soundOff: boolean;
}

/** Nothing picked and nothing to find. */
const NO_ANSWER = { chosenFriendId: null, chosenSpotId: null, round: null } as const;

export function createPassAndPlay(input: {
  setting: CatalogEntry;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  pickerName?: string;
  seekerName?: string;
  reducedMotion?: boolean;
  soundOff?: boolean;
}): PassAndPlayState {
  return {
    phase: "picker",
    pickerName: input.pickerName || "Player 1",
    seekerName: input.seekerName || "Player 2",
    setting: input.setting,
    friends: input.friends,
    spots: input.spots,
    ...NO_ANSWER,
    reducedMotion: !!input.reducedMotion,
    soundOff: !!input.soundOff,
  };
}

export function pickFriend(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.friends.some((friend) => friend.id === id)) return state;
  return { ...state, chosenFriendId: id };
}

export function pickSpot(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.spots.some((spot) => spot.id === id)) return state;
  return { ...state, chosenSpotId: id };
}

/** Who is hidden where, once both are picked. */
export interface HiddenFriend {
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
}

function hiddenFriend(state: PassAndPlayState): HiddenFriend | null {
  const friend = state.friends.find((each) => each.id === state.chosenFriendId);
  const spot = state.spots.find((each) => each.id === state.chosenSpotId);
  return state.setting && friend && spot ? { setting: state.setting, friend, spot } : null;
}

/** Show the picker their friend in the hiding spot, before anyone else holds the phone. */
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "picker" && hiddenFriend(state) ? { ...state, phase: "preview" } : state;
}

/** The picker is happy with it: cover the scene, then pass the phone. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "preview" ? { ...state, phase: "handoff" } : state;
}

/** The seeker has the phone: start the search, or go on with the one they stepped back from. */
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  if (state.round) return { ...state, phase: "searching" };
  const { reducedMotion, soundOff } = state;
  const started = startHideAndSeek({ ...hiddenFriend(state), reducedMotion, soundOff });
  return started.ok ? { ...state, phase: "searching", round: started.state } : state;
}

/** One of solo's own moves, on a search that is on screen: a tap on the cover is not a guess. */
function search(state: PassAndPlayState, step: (round: HideAndSeekState) => HideAndSeekState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = step(state.round);
  return round === state.round ? state : { ...state, phase: round.phase, round };
}

export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  return search(state, (round) => tapHideAndSeek(round, tap));
}

export function passHint(state: PassAndPlayState): PassAndPlayState {
  return search(state, requestHint);
}

/** The phone was turned. Only the search keeps a size, and turning it moves nobody. */
export function passResize(state: PassAndPlayState, viewport: { width: number; height: number }): PassAndPlayState {
  return state.round ? { ...state, round: resizeHideAndSeek(state.round, viewport) } : state;
}

/**
 * One step back. The picker still holds the phone in the preview, so their
 * pick is kept to change. Behind the cover it is forgotten: whoever taps Back
 * there may be the seeker. A search steps back to the cover, never past it.
 */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  switch (state.phase) {
    case "preview":
      return { ...state, phase: "picker" };
    case "handoff":
      return { ...state, ...NO_ANSWER, phase: "picker" };
    case "searching":
      return { ...state, phase: "handoff" };
    default:
      return state;
  }
}

/** A game that is over: who played, and nothing of what was hidden. */
function gameOver({ pickerName, seekerName }: Pick<PassAndPlayState, "pickerName" | "seekerName">): PassAndPlayState {
  return {
    phase: "exited",
    pickerName,
    seekerName,
    setting: null,
    friends: [],
    spots: [],
    ...NO_ANSWER,
    reducedMotion: false,
    soundOff: false,
  };
}

export function passExit(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "exited" ? state : gameOver(state);
}

/** After a find, the seeker hides the next friend, with nothing picked yet. */
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return { ...state, ...NO_ANSWER, phase: "picker", pickerName: state.seekerName, seekerName: state.pickerName };
}

export interface PickerView {
  phase: PassAndPlayPhase;
  setting: CatalogEntry | null;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  /** The friend in their hiding spot, to draw as the seeker will have to find it. Only in `preview`. */
  preview: HiddenFriend | null;
}

export function pickerView(state: PassAndPlayState): PickerView {
  const { phase, setting, friends, spots, chosenFriendId, chosenSpotId } = state;
  if (phase !== "picker" && phase !== "preview") {
    return { phase, setting: null, friends: [], spots: [], chosenFriendId: null, chosenSpotId: null, preview: null };
  }
  const preview = phase === "preview" ? hiddenFriend(state) : null;
  return { phase, setting, friends, spots, chosenFriendId, chosenSpotId, preview };
}

export interface PassSeekerView {
  phase: PassAndPlayPhase;
  message: string;
  /** The scene to search and who to look for: null while it is covered. */
  setting: CatalogEntry | null;
  friend: CatalogEntry | null;
  misses: number;
  hintLevel: number;
  hintArea: string | null;
  /** Null until the second hint or the find gives it away. */
  revealedSpot: HidingSpot | null;
  canSwapRoles: boolean;
}

/** What the cover says. It names the players, never who is hidden or where. */
function coverMessage({ phase, pickerName, seekerName }: PassAndPlayState): string {
  if (phase === "exited") return "";
  if (phase === "handoff") return `Pass the phone to ${seekerName}. ${seekerName}, tap Ready when you have it.`;
  return `No peeking, ${seekerName}! ${pickerName} is hiding a friend.`;
}

export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const { phase, round } = state;
  if (round && (phase === "searching" || phase === "found")) {
    const { feedback, canReplay, ...view } = seekerView(round);
    return { ...view, message: feedback, canSwapRoles: canReplay };
  }
  return {
    phase,
    message: coverMessage(state),
    setting: null,
    friend: null,
    misses: 0,
    hintLevel: 0,
    hintArea: null,
    revealedSpot: null,
    canSwapRoles: false,
  };
}

/**
 * What a reload may bring back: a search that is on screen, or just won.
 * Anything else, a cover over a paused search included, is saved as a game
 * that is over, and names no friend or spot, picked or not.
 */
export function serializePassAndPlay(state: PassAndPlayState): string {
  if (state.phase === "searching" || state.phase === "found") return JSON.stringify(state);
  const { pickerName, seekerName } = state;
  return JSON.stringify({ phase: "exited", pickerName, seekerName });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** An entry with no picture is still an entry. */
const isEntry = (value: unknown): value is CatalogEntry =>
  isRecord(value) &&
  isText(value["id"]) &&
  isText(value["name"]) &&
  ((value["art"] ?? null) === null || typeof value["art"] === "string");

const isSpot = (value: unknown): value is HidingSpot =>
  isRecord(value) &&
  ["id", "label", "area"].every((key) => isText(value[key])) &&
  ["x", "y", "occlusion", "tapRadius"].every((key) => Number.isFinite(value[key]));

/** How far a search had got. */
const isProgress = (value: unknown): value is Pick<HideAndSeekState, "misses" | "hintLevel" | "feedback"> =>
  isRecord(value) &&
  Number.isInteger(value["misses"]) &&
  (value["misses"] as number) >= 0 &&
  [0, 1, 2].includes(value["hintLevel"] as number) &&
  typeof value["feedback"] === "string";

/** Read back what `serializePassAndPlay` saved, or null when it is anything else. */
export function restorePassAndPlay(json: string | null): PassAndPlayState | null {
  let saved: unknown;
  try {
    saved = JSON.parse(json ?? "");
  } catch {
    return null;
  }
  if (!isRecord(saved)) return null;
  const { phase, pickerName, seekerName, setting, friends, spots, chosenFriendId, chosenSpotId, round } = saved;
  if (!isText(pickerName) || !isText(seekerName)) return null;
  if (phase === "exited") return gameOver({ pickerName, seekerName });
  if (phase !== "searching" && phase !== "found") return null;
  if (!isEntry(setting) || !isText(chosenFriendId) || !isText(chosenSpotId) || !isProgress(round)) return null;
  if (!Array.isArray(friends) || !friends.every(isEntry) || !Array.isArray(spots) || !spots.every(isSpot)) return null;

  // Taken back to the search by the steps that led there, so a pick that does not add up never
  // gets one. The size is left for the screen to measure: the phone may have been turned since.
  const reducedMotion = saved["reducedMotion"] === true;
  const soundOff = saved["soundOff"] === true;
  const fresh = createPassAndPlay({ setting, friends, spots, pickerName, seekerName, reducedMotion, soundOff });
  const picked = pickSpot(pickFriend(fresh, chosenFriendId), chosenSpotId);
  const ready = seekerReady(confirmHandoff(previewPick(picked)));
  if (!ready.round) return null;
  const { misses, hintLevel, feedback } = round;
  return { ...ready, phase, round: { ...ready.round, phase, misses, hintLevel, feedback } };
}
