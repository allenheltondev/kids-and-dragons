/** Hide and Seek, pass the phone (#807). One child picks a friend and spot in private, a neutral
 * handoff cover hides the scene, then a second child searches with the solo rules (#806).
 * Pure state; no gameplay writes. Nothing secret is ever serialized before searching. */
import type { CatalogEntry } from "./game-picker";
import type { HidingSpot } from "./hiding-spots";
import {
  requestHint, seekerView, startHideAndSeek, tapHideAndSeek, type HideAndSeekState,
} from "./hide-and-seek";

export type PassPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";
export interface PassAndPlayState {
  phase: PassPhase;
  pickerName: string; seekerName: string;
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null;
  /** Present only while searching or found. */
  round: HideAndSeekState | null;
}
export interface PassAndPlayInput {
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[]; pickerName?: string; seekerName?: string;
}
export function createPassAndPlay(input: PassAndPlayInput): PassAndPlayState {
  return {
    phase: "picker", pickerName: input.pickerName || "Player 1", seekerName: input.seekerName || "Player 2",
    setting: input.setting, friends: [...input.friends], spots: [...input.spots],
    chosenFriendId: null, chosenSpotId: null, round: null,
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
/** Picker-private preview; needs both choices. */
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "picker" || !state.chosenFriendId || !state.chosenSpotId) return state;
  return { ...state, phase: "preview" };
}
export interface PickerView {
  phase: PassPhase; pickerName: string; setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  chosenFriendId: string | null; chosenSpotId: string | null; canPreview: boolean;
}
/** The picker's screen. Only the picker's phases show the choices. */
export function pickerView(state: PassAndPlayState): PickerView {
  const open = state.phase === "picker" || state.phase === "preview";
  return {
    phase: state.phase, pickerName: state.pickerName, setting: state.setting,
    friends: state.friends, spots: state.spots,
    chosenFriendId: open ? state.chosenFriendId : null, chosenSpotId: open ? state.chosenSpotId : null,
    canPreview: state.phase === "picker" && !!state.chosenFriendId && !!state.chosenSpotId,
  };
}
/** Picker is done: cover the scene. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "preview") return state;
  return { ...state, phase: "handoff" };
}
/** Seeker taps Ready on the cover. */
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((s) => s.id === state.chosenSpotId);
  const r = startHideAndSeek({ setting: state.setting, friend, spot });
  if (!r.ok) return state;
  return { ...state, phase: "searching", round: r.state };
}
export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = tapHideAndSeek(state.round, tap);
  return { ...state, round, phase: round.phase === "found" ? "found" : "searching" };
}
export function passHint(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  return { ...state, round: requestHint(state.round) };
}
/** preview/handoff go back to the picker; searching goes back to the cover (never the picker). */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  if (state.phase === "preview" || state.phase === "handoff") return { ...state, phase: "picker" };
  if (state.phase === "searching") return { ...state, phase: "handoff", round: null };
  return state;
}
/** Leaving clears the answer so nothing can reopen the picker with it selected. */
export function passExit(state: PassAndPlayState): PassAndPlayState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", chosenFriendId: null, chosenSpotId: null,
    round: null };
}
/** After a find: trade places and start a fresh, unselected picker. */
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return { ...state, phase: "picker", pickerName: state.seekerName, seekerName: state.pickerName,
    chosenFriendId: null, chosenSpotId: null, round: null };
}
export interface PassSeekerView {
  phase: PassPhase; seekerName: string; message: string; friend: CatalogEntry | null;
  hintLevel: number; revealedSpot: HidingSpot | null; canSwapRoles: boolean;
  misses: number; hintArea: string | null; setting: CatalogEntry | null;
}
/** Spoiler-safe: no spot until hint 2 or found; no picker markers ever. */
export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  if ((state.phase === "searching" || state.phase === "found") && state.round) {
    const v = seekerView(state.round);
    return { phase: state.phase, seekerName: state.seekerName, message: v.feedback, friend: v.friend,
      hintLevel: v.hintLevel, revealedSpot: v.revealedSpot, canSwapRoles: state.phase === "found",
      misses: v.misses, hintArea: v.hintArea, setting: v.setting };
  }
  const message = state.phase === "handoff" ? `Pass the phone to ${state.seekerName}. Tap Ready when you have it!`
    : state.phase === "exited" ? "" : `${state.pickerName} is choosing a hiding spot.`;
  return { phase: state.phase, seekerName: state.seekerName, message, friend: null, hintLevel: 0,
    revealedSpot: null, canSwapRoles: false, misses: 0, hintArea: null, setting: null };
}
/** Before searching nothing about the answer is written. Searching/found keep the round. */
export function serializePassAndPlay(state: PassAndPlayState): string {
  if ((state.phase === "searching" || state.phase === "found") && state.round) {
    return JSON.stringify({ v: 1, phase: state.phase, pickerName: state.pickerName, seekerName: state.seekerName,
      setting: state.setting, friends: state.friends, spots: state.spots, round: state.round });
  }
  return JSON.stringify({ v: 1, phase: "exited", pickerName: state.pickerName, seekerName: state.seekerName });
}
const isObj = (x: unknown): x is Record<string, any> => typeof x === "object" && x !== null && !Array.isArray(x);
const isEntry = (x: unknown): x is CatalogEntry => isObj(x) && typeof x.id === "string" && typeof x.name === "string";
const isSpot = (x: unknown): x is HidingSpot => isObj(x) && typeof x.id === "string" && typeof x.label === "string"
  && typeof x.area === "string" && [x.x, x.y, x.tapRadius, x.occlusion].every((n) => typeof n === "number" && Number.isFinite(n));
export function restorePassAndPlay(json: string): PassAndPlayState | null {
  let d: unknown;
  try { d = JSON.parse(json); } catch { return null; }
  if (!isObj(d) || d.v !== 1 || typeof d.pickerName !== "string" || typeof d.seekerName !== "string") return null;
  const names = { pickerName: d.pickerName, seekerName: d.seekerName };
  if (d.phase === "exited") {
    return { phase: "exited", ...names, setting: { id: "", name: "", art: null }, friends: [], spots: [],
      chosenFriendId: null, chosenSpotId: null, round: null };
  }
  if (d.phase !== "searching" && d.phase !== "found") return null;
  const r = d.round;
  if (!isEntry(d.setting) || !Array.isArray(d.friends) || !d.friends.every(isEntry)
    || !Array.isArray(d.spots) || !d.spots.every(isSpot) || !isObj(r) || !isEntry(r.setting) || !isEntry(r.friend)
    || !isSpot(r.spot) || r.phase !== d.phase || !(r.hintLevel === 0 || r.hintLevel === 1 || r.hintLevel === 2)
    || typeof r.misses !== "number" || typeof r.feedback !== "string") return null;
  return { phase: d.phase, ...names, setting: d.setting, friends: d.friends, spots: d.spots,
    chosenFriendId: r.friend.id, chosenSpotId: r.spot.id, round: r as unknown as HideAndSeekState };
}
