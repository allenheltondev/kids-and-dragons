/** Hide and Seek, pass the phone (#807). One child picks a friend and a spot, then hands the
 * phone to a seeker. Pure state; no gameplay writes. Seeker views never spoil the spot. */
import type { CatalogEntry } from "./game-picker";
import type { HidingSpot } from "./hiding-spots";
import { requestHint, startHideAndSeek, tapHideAndSeek, type HideAndSeekState } from "./hide-and-seek";

export type PassPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";
export interface PassAndPlayState {
  phase: PassPhase;
  pickerName: string; seekerName: string;
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null;
  round: HideAndSeekState | null;
  /** True once a search has been backed out of: back from the cover never reaches the picker. */
  fromSearch?: boolean;
}
export function createPassAndPlay(input: {
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[]; pickerName?: string; seekerName?: string;
}): PassAndPlayState {
  return {
    phase: "picker", pickerName: input.pickerName?.trim() || "Player 1", seekerName: input.seekerName?.trim() || "Player 2",
    setting: input.setting, friends: [...(input.friends ?? [])], spots: [...(input.spots ?? [])],
    chosenFriendId: null, chosenSpotId: null, round: null,
  };
}
const cleared = (s: PassAndPlayState): PassAndPlayState => ({ ...s, chosenFriendId: null, chosenSpotId: null, round: null, fromSearch: false });
export function pickFriend(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.friends.some((f) => f.id === id)) return state;
  return { ...state, chosenFriendId: id };
}
export function pickSpot(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.spots.some((p) => p.id === id)) return state;
  return { ...state, chosenSpotId: id };
}
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "picker" || !state.chosenFriendId || !state.chosenSpotId) return state;
  return { ...state, phase: "preview" };
}
export interface PickerView {
  phase: PassPhase; pickerName: string; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null; canPreview: boolean;
}
/** Private to the picker: null unless the picker is the one holding the phone. */
export function pickerView(state: PassAndPlayState): PickerView | null {
  if (state.phase !== "picker" && state.phase !== "preview") return null;
  return {
    phase: state.phase, pickerName: state.pickerName, friends: state.friends, spots: state.spots,
    chosenFriendId: state.chosenFriendId, chosenSpotId: state.chosenSpotId,
    canPreview: !!state.chosenFriendId && !!state.chosenSpotId,
  };
}
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "preview" ? { ...state, phase: "handoff" } : state;
}
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((p) => p.id === state.chosenSpotId);
  const r = startHideAndSeek({ setting: state.setting, friend, spot });
  return r.ok ? { ...state, phase: "searching", round: r.state, fromSearch: false } : state;
}
function withRound(state: PassAndPlayState, round: HideAndSeekState): PassAndPlayState {
  return { ...state, round, phase: round.phase === "found" ? "found" : "searching" };
}
export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  return withRound(state, tapHideAndSeek(state.round, tap));
}
export function passHint(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  return withRound(state, requestHint(state.round));
}
/** preview/handoff go back to the picker; searching goes back to the cover, never the picker. */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  if (state.phase === "preview") return { ...state, phase: "picker" };
  if (state.phase === "handoff") return state.fromSearch ? state : { ...state, phase: "picker" };
  if (state.phase === "searching") return { ...state, phase: "handoff", round: null, fromSearch: true };
  return state;
}
export function passExit(state: PassAndPlayState): PassAndPlayState {
  return { ...cleared(state), phase: "exited" };
}
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return { ...cleared(state), phase: "picker", pickerName: state.seekerName, seekerName: state.pickerName };
}
export interface PassSeekerView {
  phase: PassPhase; seekerName: string; message: string; friend: CatalogEntry | null;
  hintLevel: number; revealedSpot: HidingSpot | null; canSwapRoles: boolean; covered: boolean;
}
export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const base = { phase: state.phase, seekerName: state.seekerName, canSwapRoles: state.phase === "found" };
  const r = state.round;
  if ((state.phase === "searching" || state.phase === "found") && r) {
    return { ...base, message: r.feedback, friend: r.friend, hintLevel: r.hintLevel, covered: false,
      revealedSpot: r.phase === "found" || r.hintLevel >= 2 ? r.spot : null };
  }
  const message = state.phase === "handoff" ? `Pass the phone to ${state.seekerName}. Tap Ready when you have it.`
    : state.phase === "exited" ? "" : `Wait for ${state.seekerName}'s turn.`;
  return { ...base, message, friend: null, hintLevel: 0, revealedSpot: null, covered: true };
}
/** Only a search in progress is saved; every other phase restores as exited with no answer. */
export function serializePassAndPlay(state: PassAndPlayState): string {
  const names = { pickerName: state.pickerName, seekerName: state.seekerName, setting: state.setting };
  if (state.phase === "searching" && state.round) {
    const r = state.round;
    return JSON.stringify({ v: 1, phase: "searching", ...names, friends: state.friends, spots: state.spots,
      round: { friend: r.friend, spot: r.spot, misses: r.misses, hintLevel: r.hintLevel, feedback: r.feedback } });
  }
  return JSON.stringify({ v: 1, phase: "exited", ...names });
}
const isObj = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const isEntry = (v: unknown): v is CatalogEntry => isObj(v) && typeof v.id === "string" && typeof v.name === "string" && (v.art === null || typeof v.art === "string");
const isSpot = (v: unknown): v is HidingSpot => isObj(v) && typeof v.id === "string" && typeof v.label === "string" && typeof v.area === "string"
  && ["x", "y", "occlusion", "tapRadius"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k]));
export function restorePassAndPlay(json: string): PassAndPlayState | null {
  let d: unknown;
  try { d = JSON.parse(json); } catch { return null; }
  if (!isObj(d) || d.v !== 1 || typeof d.pickerName !== "string" || typeof d.seekerName !== "string" || !isEntry(d.setting)) return null;
  const base = createPassAndPlay({ setting: d.setting, friends: [], spots: [], pickerName: d.pickerName, seekerName: d.seekerName });
  if (d.phase === "exited") return { ...base, phase: "exited" };
  if (d.phase !== "searching" || !isObj(d.round)) return null;
  const r = d.round;
  if (!Array.isArray(d.friends) || !d.friends.every(isEntry) || !Array.isArray(d.spots) || !d.spots.every(isSpot)) return null;
  if (!isEntry(r.friend) || !isSpot(r.spot) || typeof r.feedback !== "string") return null;
  if (!Number.isInteger(r.misses) || r.misses < 0 || (r.hintLevel !== 0 && r.hintLevel !== 1 && r.hintLevel !== 2)) return null;
  const started = startHideAndSeek({ setting: d.setting, friend: r.friend, spot: r.spot });
  if (!started.ok) return null;
  return { ...base, phase: "searching", friends: d.friends, spots: d.spots,
    chosenFriendId: r.friend.id, chosenSpotId: r.spot.id,
    round: { ...started.state, misses: r.misses, hintLevel: r.hintLevel, feedback: r.feedback } };
}
