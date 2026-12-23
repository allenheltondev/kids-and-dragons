/**
 * Pass-and-play Hide and Seek (#807, epic #801, builds on #806).
 *
 * One child (the picker) chooses a friend and a hiding spot, then hands the
 * same phone to a second child (the seeker) who searches. Pure state: no
 * fetch, no writes, no gameplay writes.
 *
 * Spoiler rules:
 * - The preview phase is picker-private: it shows the choice only before the
 *   handoff cover goes up.
 * - The handoff phase is a neutral cover naming the seeker; it shows no
 *   friend, spot or picker markers.
 * - `passSeekerView` before hint-2/found contains no spot id, label,
 *   coordinates, chosen-spot field or picker markers.
 * - Serialization before searching stores no answer at all; restoring it
 *   yields `exited` with nothing selected, so reload/exit never reopens the
 *   private picker with the answer.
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
  setting: CatalogEntry;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  /** Present once searching; null before the seeker taps Ready. */
  round: PassAndPlayRound | null;
  feedback: string;
}

export function createPassAndPlay(input: {
  setting: CatalogEntry;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  pickerName?: string;
  seekerName?: string;
}): PassAndPlayState {
  return {
    phase: "picker",
    pickerName: input.pickerName ?? "Picker",
    seekerName: input.seekerName ?? "Seeker",
    setting: input.setting,
    friends: input.friends,
    spots: input.spots,
    chosenFriendId: null,
    chosenSpotId: null,
    round: null,
    feedback: "",
  };
}

/** Invalid picks (unknown id, wrong phase) are ignored: the state is returned unchanged. */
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

/** Preview requires both choices; without them it is a no-op. Picker-private. */
export function previewPick(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "picker") return state;
  if (!state.chosenFriendId || !state.chosenSpotId) return state;
  return { ...state, phase: "preview" };
}

export interface PickerView {
  phase: PassAndPlayPhase;
  pickerName: string;
  setting: CatalogEntry;
  friends: CatalogEntry[];
  spots: HidingSpot[];
  chosenFriendId: string | null;
  chosenSpotId: string | null;
  canPreview: boolean;
}

export function pickerView(state: PassAndPlayState): PickerView {
  return {
    phase: state.phase,
    pickerName: state.pickerName,
    setting: state.setting,
    friends: state.friends,
    spots: state.spots,
    chosenFriendId: state.chosenFriendId,
    chosenSpotId: state.chosenSpotId,
    canPreview: !!state.chosenFriendId && !!state.chosenSpotId,
  };
}

/** From preview, cover the scene with the neutral handoff screen. */
export function confirmHandoff(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "preview") return state;
  return { ...state, phase: "handoff", feedback: "" };
}

/**
 * The seeker taps Ready on the handoff cover. Creates the round from the
 * picker's choices, or resumes the existing round when returning from a
 * back-navigation to the cover.
 */
export function seekerReady(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "handoff") return state;
  if (state.round) {
    // Resume the round in the phase it was left in (a found round stays found).
    const resume = state.round.phase === "found" ? "found" : "searching";
    return { ...state, phase: resume, round: { ...state.round, phase: resume } };
  }
  const friend = state.friends.find((f) => f.id === state.chosenFriendId);
  const spot = state.spots.find((s) => s.id === state.chosenSpotId);
  if (!friend || !spot) return state;
  return {
    ...state,
    phase: "searching",
    round: { setting: state.setting, friend, spot, misses: 0, hintLevel: 0, phase: "searching" },
    feedback: `Can you find ${friend.name}? Tap where you think they are hiding.`,
  };
}

const GENTLE = ["Not there — keep looking!", "Good try! Look somewhere else.", "Nope, not hiding there. You can do it!"];

/** Reuses the solo search tap logic (#806). */
export function passTap(state: PassAndPlayState, tap: { x: number; y: number }): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = state.round;
  if (isTapOnSpot(round.spot, tap)) {
    return {
      ...state,
      phase: "found",
      round: { ...round, phase: "found" },
      feedback: `You found ${round.friend.name}!`,
    };
  }
  const misses = round.misses + 1;
  return {
    ...state,
    round: { ...round, misses },
    feedback: GENTLE[(misses - 1) % GENTLE.length]!,
  };
}

/** Reuses the solo hint logic (#806): hint 1 narrows to the area, hint 2 names the spot. */
export function passHint(state: PassAndPlayState): PassAndPlayState {
  if (state.phase !== "searching" || !state.round) return state;
  const round = state.round;
  if (round.hintLevel >= 2) return state;
  const hintLevel = (round.hintLevel + 1) as 1 | 2;
  return {
    ...state,
    round: { ...round, hintLevel },
    feedback: hintLevel === 1
      ? `Hint: look ${round.spot.area}.`
      : `Hint: look by ${round.spot.label}.`,
  };
}

/**
 * Back navigation. Preview and handoff (before any search) return to the
 * picker. Once a round exists, back from searching or found goes to the
 * handoff cover only — never the picker, so the answer is never re-exposed.
 */
export function passBack(state: PassAndPlayState): PassAndPlayState {
  switch (state.phase) {
    case "preview":
      return { ...state, phase: "picker" };
    case "handoff":
      // Before the search starts, back returns to the picker. After it
      // started (round exists), the cover stays: never reopen the picker.
      return state.round ? state : { ...state, phase: "picker" };
    case "searching":
    case "found":
      return { ...state, phase: "handoff" };
    default:
      return state;
  }
}

/** Exit clears the answer so a reload never reopens the picker with it selected. */
export function passExit(state: PassAndPlayState): PassAndPlayState {
  return {
    ...state,
    phase: "exited",
    chosenFriendId: null,
    chosenSpotId: null,
    round: null,
    feedback: "",
  };
}

/** After found, swap exchanges the roles and clears the answer for a fresh pick. */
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
    feedback: "",
  };
}

export interface PassSeekerView {
  phase: PassAndPlayPhase;
  message: string;
  friend: CatalogEntry | null;
  hintLevel: number;
  revealedSpot: HidingSpot | null;
  canSwapRoles: boolean;
  misses: number;
  seekerName: string;
}

/**
 * The seeker's view. Before hint-2 or found, `revealedSpot` is null and no
 * spot id, label, coordinates, chosen-spot field or picker markers appear.
 * The handoff cover names only the seeker.
 */
export function passSeekerView(state: PassAndPlayState): PassSeekerView {
  const round = state.round;
  const revealed = state.phase === "found" || (round !== null && round.hintLevel >= 2);
  // On the handoff cover (before searching) there is no round yet: the view
  // is a neutral cover naming the seeker, with no friend or spot.
  const message = state.phase === "handoff" && !round
    ? `Pass the phone to ${state.seekerName}. Tap Ready when you are holding it.`
    : state.feedback;
  return {
    phase: state.phase,
    message,
    friend: round?.friend ?? null,
    hintLevel: round?.hintLevel ?? 0,
    revealedSpot: revealed && round ? round.spot : null,
    canSwapRoles: state.phase === "found",
    misses: round?.misses ?? 0,
    seekerName: state.seekerName,
  };
}

const SERIAL_VERSION = 1;

/**
 * Serialize for reload safety. Before searching (picker/preview/handoff) and
 * after exit, no answer is stored at all: the string carries only the version,
 * the two names and an `exited` marker — no setting, no friends, no spots, no
 * chosen ids — so no chosen spot id appears anywhere in it. Restoring yields
 * `exited` with nothing selected. During searching/found the round is stored
 * so a reload resumes the search with the seeker view still spoiler-safe.
 */
export function serializePassAndPlay(state: PassAndPlayState): string {
  if (state.round && (state.phase === "searching" || state.phase === "found")) {
    return JSON.stringify({
      v: SERIAL_VERSION,
      phase: state.phase,
      pickerName: state.pickerName,
      seekerName: state.seekerName,
      setting: state.setting,
      friends: state.friends,
      spots: state.spots,
      round: state.round,
      feedback: state.feedback,
    });
  }
  // No round in progress: store no answer at all. Restoring yields exited.
  return JSON.stringify({
    v: SERIAL_VERSION,
    phase: "exited",
    pickerName: state.pickerName,
    seekerName: state.seekerName,
  });
}

/**
 * Restore a serialized state. Garbage (unparseable, wrong version, unknown
 * phase, malformed round) returns null. A pre-search serialization (only
 * names and an `exited` marker) restores as `exited` with nothing selected
 * and empty pools. A searching/found one resumes the round. Phases that
 * would reopen the private picker (picker/preview/handoff) are never
 * restored into.
 */
export function restorePassAndPlay(json: string): PassAndPlayState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== SERIAL_VERSION) return null;
  if (typeof obj.pickerName !== "string" || typeof obj.seekerName !== "string") return null;

  const phase = obj.phase;

  // The pre-search / exited format: names only, no pools, no answer.
  if (phase === "exited") {
    return {
      phase: "exited",
      pickerName: obj.pickerName,
      seekerName: obj.seekerName,
      setting: { id: "", name: "", art: null },
      friends: [],
      spots: [],
      chosenFriendId: null,
      chosenSpotId: null,
      round: null,
      feedback: "",
    };
  }

  if (phase !== "searching" && phase !== "found") return null;
  if (typeof obj.setting !== "object" || obj.setting === null) return null;
  if (!Array.isArray(obj.friends) || !Array.isArray(obj.spots)) return null;
  const r = obj.round;
  if (typeof r !== "object" || r === null) return null;
  const round = r as Record<string, unknown>;
  if (typeof round.setting !== "object" || round.setting === null) return null;
  if (typeof round.friend !== "object" || round.friend === null) return null;
  if (typeof round.spot !== "object" || round.spot === null) return null;
  if (typeof round.misses !== "number" || typeof round.hintLevel !== "number") return null;
  const spot = round.spot as HidingSpot;
  if (typeof spot.id !== "string" || typeof spot.x !== "number" || typeof spot.y !== "number") return null;
  return {
    phase,
    pickerName: obj.pickerName,
    seekerName: obj.seekerName,
    setting: obj.setting as CatalogEntry,
    friends: obj.friends as CatalogEntry[],
    spots: obj.spots as HidingSpot[],
    chosenFriendId: null,
    chosenSpotId: null,
    round: {
      setting: round.setting as CatalogEntry,
      friend: round.friend as CatalogEntry,
      spot,
      misses: round.misses,
      hintLevel: Math.min(2, Math.max(0, round.hintLevel)) as 0 | 1 | 2,
      phase,
    },
    feedback: typeof obj.feedback === "string" ? obj.feedback : "",
  };
}
