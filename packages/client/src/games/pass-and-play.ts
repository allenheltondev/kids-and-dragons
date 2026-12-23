/** Pass-the-phone Hide and Seek (#807). Privacy invariant: the seeker view
 * and any pre-handoff serialization never carry the hiding spot. */
import type { CatalogEntry } from "./game-picker";
import type { HidingSpot } from "./hiding-spots";
import { requestHint, seekerView, startHideAndSeek, tapHideAndSeek, type HideAndSeekState } from "./hide-and-seek";
export type PassPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";
export interface PassAndPlayState {
  phase: PassPhase; setting: CatalogEntry;
  friends: CatalogEntry[]; spots: HidingSpot[];
  pickerName: string; seekerName: string;
  chosenFriendId: string | null; chosenSpotId: string | null;
  round: HideAndSeekState | null;
}
export function createPassAndPlay(input: {
  setting: CatalogEntry; friends: CatalogEntry[]; spots: HidingSpot[];
  pickerName?: string; seekerName?: string;
}): PassAndPlayState {
  return { phase: "picker", setting: input.setting, friends: [...input.friends], spots: [...input.spots],
    pickerName: input.pickerName ?? "Player 1", seekerName: input.seekerName ?? "Player 2",
    chosenFriendId: null, chosenSpotId: null, round: null };
}
export function pickFriend(state: PassAndPlayState, friendId: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.friends.some((f) => f.id === friendId)) return state;
  return { ...state, chosenFriendId: friendId };
}
export function pickSpot(state: PassAndPlayState, spotId: string): PassAndPlayState {
  if (state.phase !== "picker" || !state.spots.some((s) => s.id === spotId)) return state;
  return { ...state, chosenSpotId: spotId };
}
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "picker" && state.chosenFriendId && state.chosenSpotId
    ? { ...state, phase: "preview" } : state;
}
/** Private picker/preview view — only ever shown to the picker. */
export function pickerView(state: PassAndPlayState) {
  return { phase: state.phase, pickerName: state.pickerName, setting: state.setting,
    friends: state.friends, spots: state.spots,
    chosenFriendId: state.chosenFriendId, chosenSpotId: state.chosenSpotId };
}
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "preview" ? { ...state, phase: "handoff" } : state;
}
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((s) => s.id === state.chosenSpotId);
  const r = startHideAndSeek({ setting: state.setting, friend, spot });
  if (!r.ok) return { ...state, phase: "exited", chosenFriendId: null, chosenSpotId: null };
  return { ...state, phase: "searching", round: r.state };
}
export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = tapHideAndSeek(state.round, tap);
  return { ...state, round, phase: round.phase === "found" ? "found" : "searching" };
}
export function passHint(state: PassAndPlayState): PassAndPlayState {
  return state.phase === "searching" && state.round ? { ...state, round: requestHint(state.round) } : state;
}
export function passBack(state: PassAndPlayState): PassAndPlayState {
  if (state.phase === "preview") return { ...state, phase: "picker" };
  if (state.phase === "handoff") return { ...state, phase: "picker" }; // seeker hasn't seen anything yet
  if (state.phase === "searching") return { ...state, phase: "handoff" }; // cover, never the picker
  return state;
}
export function passExit(state: PassAndPlayState): PassAndPlayState {
  return { ...state, phase: "exited", chosenFriendId: null, chosenSpotId: null, round: null };
}
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return { ...state, phase: "picker", pickerName: state.seekerName, seekerName: state.pickerName,
    chosenFriendId: null, chosenSpotId: null, round: null };
}
/** Neutral handoff/seeker view: no spot id, label, coords, or picker markers. */
export function passSeekerView(state: PassAndPlayState) {
  const base = { phase: state.phase, seekerName: state.seekerName, setting: state.setting,
    message: state.phase === "handoff" ? `Pass the phone to ${state.seekerName}. Tap Ready when you are!` : "" };
  if ((state.phase === "searching" || state.phase === "found") && state.round)
    return { ...base, ...seekerView(state.round), canSwapRoles: state.phase === "found" };
  return { ...base, friend: null, misses: 0, hintLevel: 0, feedback: base.message,
    hintArea: null, revealedSpot: null, canReplay: false, canSwapRoles: false };
}
/** Reload-safe serialization: before the seeker is searching, the answer is
 * not stored at all, so a reload cannot reopen the picker with it selected. */
export function serializePassAndPlay(state: PassAndPlayState): string {
  if (state.phase === "searching" || state.phase === "found")
    return JSON.stringify({ v: 1, phase: state.phase, setting: state.setting, friends: state.friends,
      spots: state.spots, pickerName: state.pickerName, seekerName: state.seekerName,
      chosenFriendId: state.chosenFriendId, chosenSpotId: state.chosenSpotId, round: state.round });
  return JSON.stringify({ v: 1, phase: "exited", setting: state.setting, friends: state.friends,
    spots: [], pickerName: state.pickerName, seekerName: state.seekerName });
}
export function restorePassAndPlay(json: string): PassAndPlayState | null {
  try {
    const raw = JSON.parse(json);
    if (!raw || raw.v !== 1 || !raw.setting) return null;
    const base = createPassAndPlay({ setting: raw.setting, friends: raw.friends ?? [], spots: raw.spots ?? [],
      pickerName: raw.pickerName, seekerName: raw.seekerName });
    if (raw.phase === "searching" || raw.phase === "found")
      return { ...base, phase: raw.phase, chosenFriendId: raw.chosenFriendId ?? null,
        chosenSpotId: raw.chosenSpotId ?? null, round: raw.round ?? null };
    return { ...base, phase: "exited" };
  } catch { return null; }
}
