/** Hide and Seek, pass the phone (#807). One child hides a friend, another searches.
 * Pure state; no writes. The answer lives only in the picker and in a running search. */
import type { CatalogEntry, HidingSpot } from "./hiding-spots";
import { requestHint, startHideAndSeek, tapHideAndSeek, type HideAndSeekState } from "./hide-and-seek";

export type PassPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";
export interface PassAndPlayState {
  phase: PassPhase;
  pickerName: string; seekerName: string;
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null;
  round: HideAndSeekState | null;
  /** True once the seeker has tapped Ready; a handoff after that is a cover over a running search. */
  searched: boolean;
}
export function createPassAndPlay(input: {
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[]; pickerName?: string; seekerName?: string;
}): PassAndPlayState {
  return {
    phase: "picker", pickerName: input.pickerName || "Player 1", seekerName: input.seekerName || "Player 2",
    setting: input.setting, friends: [...input.friends], spots: [...input.spots],
    chosenFriendId: null, chosenSpotId: null, round: null, searched: false,
  };
}
export function pickFriend(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.friends.some((f) => f.id === id)) return state;
  return { ...state, chosenFriendId: id };
}
export function pickSpot(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.spots.some((s) => s.id === id)) return state;
  return { ...state, chosenSpotId: id };
}
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "picker" || !state.chosenFriendId || !state.chosenSpotId) return state;
  return { ...state, phase: "preview" };
}
export interface PickerView {
  phase: PassPhase; pickerName: string; setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null;
}
/** Private to the picker: the answer is only shown while picking or previewing. */
export function pickerView(state: PassAndPlayState): PickerView {
  const open = state.phase === "picker" || state.phase === "preview";
  return {
    phase: state.phase, pickerName: state.pickerName, setting: state.setting, friends: state.friends, spots: state.spots,
    chosenFriendId: open ? state.chosenFriendId : null, chosenSpotId: open ? state.chosenSpotId : null,
  };
}
/** The picker is done: cover the scene. The answer is copied into the round; pickerView stops showing it. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "preview") return state;
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((s) => s.id === state.chosenSpotId);
  const r = startHideAndSeek({ setting: state.setting, friend, spot });
  if (!r.ok) return state;
  return { ...state, phase: "handoff", round: r.state };
}
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff" || !state.round) return state;
  return { ...state, phase: "searching", searched: true };
}
function withRound(state: PassAndPlayState, f: (r: HideAndSeekState) => HideAndSeekState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = f(state.round);
  return { ...state, round, phase: round.phase === "found" ? "found" : "searching" };
}
export const passTap = (state: PassAndPlayState, tap: { x: number; y: number }) => withRound(state, (r) => tapHideAndSeek(r, tap));
export const passHint = (state: PassAndPlayState) => withRound(state, requestHint);
function cleared(state: PassAndPlayState): PassAndPlayState {
  return { ...state, chosenFriendId: null, chosenSpotId: null, round: null };
}
export function passBack(state: PassAndPlayState): PassAndPlayState {
  switch (state.phase) {
    case "preview": return { ...state, phase: "picker" };
    case "handoff": return state.searched ? passExit(state) : { ...state, phase: "picker", round: null };
    case "searching": return { ...state, phase: "handoff" }; // cover only, never the picker
    case "picker": return passExit(state);
    default: return state;
  }
}
export function passExit(state: PassAndPlayState): PassAndPlayState {
  return { ...cleared(state), phase: "exited" };
}
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return { ...cleared(state), phase: "picker", pickerName: state.seekerName, seekerName: state.pickerName };
}
export interface PassSeekerView {
  phase: PassPhase; seekerName: string; setting: CatalogEntry | null; message: string;
  friend: CatalogEntry | null; hintLevel: number; hintArea: string | null; revealedSpot: HidingSpot | null; canSwapRoles: boolean;
}
export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const base = { phase: state.phase, seekerName: state.seekerName, canSwapRoles: state.phase === "found" };
  const r = state.round;
  if (state.phase === "handoff") return { ...base, setting: null, friend: null, hintLevel: 0, hintArea: null, revealedSpot: null,
    message: `Pass the phone to ${state.seekerName}. Tap Ready when you have it.` };
  if (!r || (state.phase !== "searching" && state.phase !== "found")) return { ...base, setting: null, friend: null, hintLevel: 0, hintArea: null, revealedSpot: null,
    message: state.phase === "exited" ? "" : `${state.seekerName}, wait for your turn to search.` };
  const revealed = state.phase === "found" || r.hintLevel >= 2;
  return { ...base, setting: r.setting, friend: r.friend, hintLevel: r.hintLevel, message: r.feedback,
    hintArea: r.hintLevel >= 1 ? r.spot.area : null, revealedSpot: revealed ? r.spot : null };
}
/** Before the search starts nothing about the answer is saved: a reload comes back exited. */
export function serializePassAndPlay(state: PassAndPlayState): string {
  const names = { pickerName: state.pickerName, seekerName: state.seekerName };
  if ((state.phase === "searching" || state.phase === "found") && state.round) {
    const r = state.round;
    return JSON.stringify({ v: 1, ...names, phase: state.phase, setting: state.setting, friends: state.friends, spots: state.spots,
      round: { friend: r.friend, spot: r.spot, misses: r.misses, hintLevel: r.hintLevel, feedback: r.feedback, phase: r.phase } });
  }
  return JSON.stringify({ v: 1, ...names, phase: "exited", setting: state.setting, friends: state.friends });
}
const isEntry = (e: any): e is CatalogEntry => !!e && typeof e.id === "string" && typeof e.name === "string" && (e.art === null || typeof e.art === "string");
const isSpot = (s: any): s is HidingSpot => !!s && typeof s.id === "string" && typeof s.label === "string" && typeof s.area === "string"
  && ["x", "y", "occlusion", "tapRadius"].every((k) => typeof s[k] === "number" && Number.isFinite(s[k]));
export function restorePassAndPlay(json: string): PassAndPlayState | null {
  let d: any;
  try { d = JSON.parse(json); } catch { return null; }
  if (!d || typeof d !== "object" || d.v !== 1 || typeof d.pickerName !== "string" || typeof d.seekerName !== "string" || !isEntry(d.setting)) return null;
  const friends = Array.isArray(d.friends) && d.friends.every(isEntry) ? d.friends as CatalogEntry[] : null;
  if (!friends) return null;
  const base = createPassAndPlay({ setting: d.setting, friends, spots: [], pickerName: d.pickerName, seekerName: d.seekerName });
  if (d.phase === "exited") return { ...base, phase: "exited" };
  if (d.phase !== "searching" && d.phase !== "found") return null;
  const r = d.round;
  if (!Array.isArray(d.spots) || !d.spots.every(isSpot) || !r || !isEntry(r.friend) || !isSpot(r.spot)) return null;
  if (!Number.isInteger(r.misses) || r.misses < 0 || ![0, 1, 2].includes(r.hintLevel) || typeof r.feedback !== "string") return null;
  if (!["searching", "found"].includes(r.phase) || (d.phase === "found") !== (r.phase === "found")) return null;
  const started = startHideAndSeek({ setting: d.setting, friend: r.friend, spot: r.spot });
  if (!started.ok) return null;
  const round: HideAndSeekState = { ...started.state, phase: r.phase, misses: r.misses, hintLevel: r.hintLevel, feedback: r.feedback };
  return { ...base, spots: d.spots, phase: d.phase, round, searched: true, chosenFriendId: r.friend.id, chosenSpotId: r.spot.id };
}
