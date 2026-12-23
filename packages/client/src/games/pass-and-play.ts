/** Pass-and-play Hide and Seek (#807, depends on #806). Pure state; seeker view never spoils.
 *
 * One child (the picker) chooses a friend and a hiding spot, previews the
 * choice privately, then covers the scene with a neutral handoff screen
 * before passing the phone to the seeker. The seeker searches using the
 * same tap and hint rules as the solo game (#806), but the seeker view
 * never reveals the spot before hint level 2 or a find. Serializing before
 * the search starts stores no answer at all: a reload or exit never
 * reopens the picker with the answer selected.
 */
import type { CatalogEntry } from "./game-picker";
import { isTapOnSpot, type HidingSpot } from "./hiding-spots";

export type PassAndPlayPhase = "picker" | "preview" | "handoff" | "searching" | "found" | "exited";

export interface PassAndPlayRound {
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: 0 | 1 | 2;
  phase: "searching" | "found";
}

export interface PassAndPlayState {
  phase: PassAndPlayPhase;
  pickerName: string;
  seekerName: string;
  setting: CatalogEntry | null;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  round: PassAndPlayRound | null;
}

export interface CreatePassAndPlayInput {
  setting: CatalogEntry | null;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  pickerName?: string;
  seekerName?: string;
}

export function createPassAndPlay(input: CreatePassAndPlayInput): PassAndPlayState {
  return {
    phase: "picker",
    pickerName: input.pickerName ?? "Picker",
    seekerName: input.seekerName ?? "Seeker",
    setting: input.setting,
    friends: input.friends ?? [],
    spots: input.spots ?? [],
    chosenFriendId: null,
    chosenSpotId: null,
    round: null,
  };
}

export function pickFriend(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker") return state;
  if (!state.friends.some((f) => f.id === id)) return state;
  return { ...state, chosenFriendId: id };
}

export function pickSpot(state: PassAndPlayState, id: string): PassAndPlayState {
  if (state.phase !== "picker") return state;
  if (!state.spots.some((s) => s.id === id)) return state;
  return { ...state, chosenSpotId: id };
}

/** Preview is picker-private: both choices required, and the seeker view stays covered. */
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "picker") return state;
  if (!state.chosenFriendId || !state.chosenSpotId) return state;
  return { ...state, phase: "preview" };
}

/** What the picker sees: their own choices, never the seeker's view. */
export interface PickerView {
  phase: PassAndPlayPhase;
  pickerName: string;
  seekerName: string;
  setting: CatalogEntry | null;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  chosenFriend: CatalogEntry | null;
  chosenSpot: HidingSpot | null;
  canPreview: boolean;
}

export function pickerView(state: PassAndPlayState): PickerView {
  const chosenFriend = state.friends.find((f) => f.id === state.chosenFriendId) ?? null;
  const chosenSpot = state.spots.find((s) => s.id === state.chosenSpotId) ?? null;
  return {
    phase: state.phase,
    pickerName: state.pickerName,
    seekerName: state.seekerName,
    setting: state.setting,
    friends: state.friends,
    spots: state.spots,
    chosenFriendId: state.chosenFriendId,
    chosenSpotId: state.chosenSpotId,
    chosenFriend,
    chosenSpot,
    canPreview: state.phase === "picker" && chosenFriend !== null && chosenSpot !== null,
  };
}

/** Cover the scene with a neutral handoff screen naming the seeker. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "preview") return state;
  return { ...state, phase: "handoff" };
}

const GENTLE = ["Not there — keep looking!", "Good try! Look somewhere else.", "Nope, not hiding there. You can do it!"];

/** The seeker taps Ready: the solo search (#806) begins with the chosen friend and spot. */
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((s) => s.id === state.chosenSpotId);
  if (!state.setting || !friend || !spot) return state;
  return {
    ...state,
    phase: "searching",
    round: {
      setting: state.setting,
      friend,
      spot,
      misses: 0,
      hintLevel: 0,
      phase: "searching",
    },
  };
}

export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = state.round;
  if (isTapOnSpot(round.spot, tap)) {
    return { ...state, phase: "found", round: { ...round, phase: "found" } };
  }
  return { ...state, round: { ...round, misses: round.misses + 1 } };
}

export function passHint(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = state.round;
  if (round.hintLevel >= 2) return state;
  return { ...state, round: { ...round, hintLevel: (round.hintLevel + 1) as 1 | 2 } };
}

/** Back: preview/handoff return to the picker; searching/found return to the handoff cover only, never the picker. */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  switch (state.phase) {
    case "preview":
    case "handoff":
      return { ...state, phase: "picker" };
    case "searching":
    case "found":
      return { ...state, phase: "handoff" };
    default:
      return state;
  }
}

export function passExit(state: PassAndPlayState): PassAndPlayState {
  return { ...state, phase: "exited", round: null, chosenFriendId: null, chosenSpotId: null };
}

/** After a find, offer to swap roles: the seeker becomes the picker and the answer is cleared. */
export function swapRoles(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "found") return state;
  return {
    ...state,
    phase: "picker",
    pickerName: state.seekerName,
    seekerName: state.pickerName,
    chosenFriendId: null,
    chosenSpotId: null,
    round: null,
  };
}

/**
 * What the seeker sees. Before hint level 2 or a find, this contains no spot
 * id, label, coordinates, chosen-spot field, or picker markers — only the
 * friend being sought, the miss count, and gentle feedback.
 */
export interface PassSeekerView {
  phase: PassAndPlayPhase;
  message: string;
  friend: CatalogEntry | null;
  misses: number;
  hintLevel: number;
  hintArea: string | null;
  revealedSpot: HidingSpot | null;
  canSwapRoles: boolean;
}

export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const round = state.round;

  if (state.phase === "handoff") {
    return {
      phase: state.phase,
      message: `Pass the phone to ${state.seekerName}. Tap Ready when you are.`,
      friend: null,
      misses: 0,
      hintLevel: 0,
      hintArea: null,
      revealedSpot: null,
      canSwapRoles: false,
    };
  }

  if ((state.phase === "searching" || state.phase === "found") && round) {
    const revealed = state.phase === "found" || round.hintLevel >= 2;
    const message =
      state.phase === "found"
        ? `You found ${round.friend.name}!`
        : round.misses > 0 && round.hintLevel === 0
          ? GENTLE[(round.misses - 1) % GENTLE.length]!
          : round.hintLevel === 0
            ? `Can you find ${round.friend.name}? Tap where you think they are hiding.`
            : round.hintLevel === 1
              ? `Hint: look ${round.spot.area}.`
              : `Hint: look by ${round.spot.label}.`;
    return {
      phase: state.phase,
      message,
      friend: round.friend,
      misses: round.misses,
      hintLevel: round.hintLevel,
      hintArea: round.hintLevel >= 1 ? round.spot.area : null,
      revealedSpot: revealed ? round.spot : null,
      canSwapRoles: state.phase === "found",
    };
  }

  // picker, preview, exited: the seeker sees nothing of the answer.
  return {
    phase: state.phase,
    message: "",
    friend: null,
    misses: 0,
    hintLevel: 0,
    hintArea: null,
    revealedSpot: null,
    canSwapRoles: false,
  };
}

/*
 * Serialization. Before the search starts, the string stores no answer at
 * all — no chosen spot id, no chosen friend id, not even the spots list —
 * so a reload or exit never reopens the picker with the answer selected.
 * Restoring such a string yields `exited` with nothing selected. During the
 * search the round is stored so a reload restores it, and the seeker view
 * remains spoiler-safe. Garbage returns null.
 */

interface SerializedPassAndPlay {
  v: 1;
  phase: "exited" | "searching" | "found";
  pickerName: string;
  seekerName: string;
  round?: PassAndPlayRound;
}

export function serializePassAndPlay(state: PassAndPlayState): string {
  // Pre-searching phases (picker, preview, handoff): store no answer at all.
  if (state.phase === "picker" || state.phase === "preview" || state.phase === "handoff") {
    const payload: SerializedPassAndPlay = {
      v: 1,
      phase: "exited",
      pickerName: state.pickerName,
      seekerName: state.seekerName,
    };
    return JSON.stringify(payload);
  }
  if ((state.phase === "searching" || state.phase === "found") && state.round) {
    const payload: SerializedPassAndPlay = {
      v: 1,
      phase: state.phase,
      pickerName: state.pickerName,
      seekerName: state.seekerName,
      round: state.round,
    };
    return JSON.stringify(payload);
  }
  const payload: SerializedPassAndPlay = {
    v: 1,
    phase: "exited",
    pickerName: state.pickerName,
    seekerName: state.seekerName,
  };
  return JSON.stringify(payload);
}

export function restorePassAndPlay(json: string): PassAndPlayState | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record["v"] !== 1) return null;
  const pickerName = typeof record["pickerName"] === "string" ? record["pickerName"] : "Picker";
  const seekerName = typeof record["seekerName"] === "string" ? record["seekerName"] : "Seeker";

  if (record["phase"] === "exited") {
    return {
      phase: "exited",
      pickerName,
      seekerName,
      setting: null,
      friends: [],
      spots: [],
      chosenFriendId: null,
      chosenSpotId: null,
      round: null,
    };
  }

  if (record["phase"] === "searching" || record["phase"] === "found") {
    const raw = record["round"];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    const setting = r["setting"] as CatalogEntry | undefined;
    const friend = r["friend"] as CatalogEntry | undefined;
    const spot = r["spot"] as HidingSpot | undefined;
    if (!setting || typeof setting !== "object" || !setting.id || !setting.name) return null;
    if (!friend || typeof friend !== "object" || !friend.id || !friend.name) return null;
    if (!spot || typeof spot !== "object" || !spot.id || typeof spot.x !== "number" || typeof spot.y !== "number") return null;
    const misses = typeof r["misses"] === "number" ? r["misses"] : 0;
    const hintLevel = r["hintLevel"] === 1 || r["hintLevel"] === 2 ? r["hintLevel"] : 0;
    const round: PassAndPlayRound = {
      setting,
      friend,
      spot,
      misses,
      hintLevel: hintLevel as 0 | 1 | 2,
      phase: record["phase"] === "found" ? "found" : "searching",
    };
    return {
      phase: record["phase"],
      pickerName,
      seekerName,
      setting,
      friends: [friend],
      spots: [spot],
      chosenFriendId: friend.id,
      chosenSpotId: spot.id,
      round,
    };
  }

  return null;
}
