/**
 * The Hide and Seek round (#806): one painting from #805, a friend to find,
 * tapped until found. The engine (hide-and-seek.ts) owns every rule; this
 * draws it and turns taps into painting coordinates.
 *
 * The stage is sized to the painting's own shape, so the whole painting shows
 * and a spot is never cropped out on a phone. Its measured size goes back to
 * the engine on every rotation, so the spot and the progress carry over.
 */

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactElement } from "react";
import { cue } from "../audio/cue";
import { soundSwitchedOff } from "../audio/engine";
import { reducedMotion } from "../a11y/prefs";
import { HIDING_SETTINGS, selectHidingSpot, spotPlacement } from "./hiding-spots";
import {
  paintingToView,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  viewToPainting,
  type HideAndSeekState,
} from "./hide-and-seek";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameRoundProps } from "./camp-games-shell";
import "./hide-and-seek.css";

const DEFAULT_ASPECT = 16 / 9;
/** The figure peeking out of its spot, as a fraction of the painting (spotPlacement's default). */
const FIGURE = { width: 0.18, height: 0.24 };

/** A fresh round at a spot other than the last one, with the buddy when the catalog has one. */
function pickRound(catalog: CampGameCatalog, previousSpotId: string | null): HideAndSeekState | null {
  const pick = selectHidingSpot(catalog, { previousSpotId });
  if (!pick.ok) return null;
  const start = startHideAndSeek({
    setting: pick.setting,
    friend: pick.friend,
    spot: pick.spot,
    reducedMotion: reducedMotion(),
    soundOff: soundSwitchedOff(),
  });
  return start.ok ? start.state : null;
}

const percent = (fraction: number): string => `${fraction * 100}%`;

export function HideAndSeekRound({ catalog }: CampGameRoundProps): ReactElement {
  const [state, setState] = useState<HideAndSeekState | null>(() => pickRound(catalog, null));
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const stage = useRef<HTMLDivElement | null>(null);
  const hasRound = state !== null;

  // Rotation or a resize: measure the stage and hand the engine its new viewport. The spot and progress carry over.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = (): void => {
      const rect = el.getBoundingClientRect();
      setState((prev) => (prev ? resizeHideAndSeek(prev, { width: rect.width, height: rect.height }) : prev));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasRound]);

  if (!state) {
    return (
      <div className="hide-seek">
        <p className="hide-seek__feedback" role="status">Find a few more places on your adventures, then come back and play.</p>
      </div>
    );
  }

  const view = seekerView(state);
  const painting = HIDING_SETTINGS.find((s) => s.settingId === state.setting.id);
  const { viewport } = state;
  const placement = spotPlacement(state.spot, viewport, FIGURE, aspect);
  const found = view.phase === "found";

  const onStageClick = (event: MouseEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    const point = viewToPainting(
      { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height },
      { width: rect.width, height: rect.height },
      aspect,
    );
    const next = tapHideAndSeek(state, point);
    if (next === state) return;
    setState(next);
    if (!state.soundOff) {
      if (next.phase === "found") cue("chime-echo");
      else if (next.misses > state.misses) cue("tap");
    }
  };

  // The first hint's cell, drawn where it sits on this stage.
  let hintBox: { left: number; top: number; width: number; height: number } | null = null;
  if (view.hintArea) {
    const { left, top, width, height } = view.hintArea;
    const a = paintingToView({ x: left, y: top }, viewport, aspect);
    const b = paintingToView({ x: left + width, y: top + height }, viewport, aspect);
    hintBox = { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
  }

  return (
    <div className={`hide-seek${state.reducedMotion ? " hide-seek--still" : ""}`} data-testid="hide-and-seek" data-phase={state.phase}>
      <p className="hide-seek__feedback" role="status" aria-live="polite">{view.feedback}</p>
      <div
        ref={stage}
        className="hide-seek__stage"
        style={{ "--hide-seek-aspect": aspect } as CSSProperties}
        role="group"
        aria-label="The painting to search"
        data-testid="hide-seek-stage"
        onClick={onStageClick}
      >
        {painting ? (
          <img
            className="hide-seek__painting"
            src={painting.art}
            alt=""
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) setAspect(naturalWidth / naturalHeight);
            }}
          />
        ) : null}
        {hintBox ? (
          <div
            className="hide-seek__hint-area"
            data-testid="hide-seek-hint-area"
            style={{ left: percent(hintBox.left), top: percent(hintBox.top), width: percent(hintBox.width), height: percent(hintBox.height) }}
          />
        ) : null}
        <div
          className={`hide-seek__figure${found ? " hide-seek__figure--found" : ""}`}
          data-testid="hide-seek-figure"
          style={{
            left: percent(placement.left),
            top: percent(placement.top),
            width: percent(placement.width),
            height: percent(placement.height),
            // Before the find only the part above the hiding place peeks out; the find shows the whole friend.
            clipPath: found ? undefined : `inset(0 0 ${state.spot.occlusion * 100}% 0)`,
          }}
        >
          {state.friend.art ? <img src={state.friend.art} alt="" /> : null}
        </div>
        {view.revealedSpot !== null ? (
          // Hint 2 and the find point at the hiding place: the ring is the tap target, drawn where a tap counts.
          <div
            className="hide-seek__ring"
            data-testid="hide-seek-ring"
            style={{
              left: percent(placement.tap.left),
              top: percent(placement.tap.top),
              width: percent(placement.tap.width),
              height: percent(placement.tap.height),
            }}
          />
        ) : null}
      </div>
      <div className="hide-seek__controls">
        <button
          type="button"
          className="camp-games__button hide-seek__button kad-tap kad-focusable"
          disabled={view.phase !== "searching" || view.hintLevel >= 2}
          onClick={() => setState((prev) => (prev ? requestHint(prev) : prev))}
        >
          {view.hintLevel === 0 ? "Give me a hint" : view.hintLevel === 1 ? "Show me where" : "No more hints"}
        </button>
        {view.canReplay ? (
          <button
            type="button"
            className="camp-games__button hide-seek__button kad-tap kad-focusable"
            onClick={() => setState((prev) => {
              if (!prev) return prev;
              const pick = selectHidingSpot(catalog, { previousSpotId: prev.spot.id, friendId: prev.friend.id });
              if (!pick.ok) return prev;
              const next = replayHideAndSeek(prev, { setting: pick.setting, friend: pick.friend, spot: pick.spot });
              return next.ok ? next.state : prev;
            })}
          >
            Play again
          </button>
        ) : null}
      </div>
    </div>
  );
}
