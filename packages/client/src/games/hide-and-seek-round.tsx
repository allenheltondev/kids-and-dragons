/**
 * The Hide and Seek round on screen (#806, epic #801). The logic is in
 * hide-and-seek.ts; this draws it. The painting is the tap surface: a tap is
 * read in painting coordinates, where the figure is drawn, so the target and
 * the friend line up at every size and orientation.
 *
 * The painting is fitted, never cropped, so every spot is on screen.
 *
 * The round is solvable with no motion and no sound: every state change is
 * also written in the feedback line, which is always on screen.
 */

import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactElement } from "react";
import { reducedMotion } from "../a11y/prefs";
import { cue, getAudioProbe } from "../audio/cue";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  PAINTING_ASPECT,
  boxToViewport,
  paintingFor,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  spotLayout,
  startHideAndSeek,
  tapHideAndSeek,
  viewportToPainting,
  type HideAndSeekState,
} from "./hide-and-seek";
import { selectHidingSpot } from "./hiding-spots";
import "./hide-and-seek.css";

/** The spot the last round dealt, so a replay deals a different one when it can. */
let lastSpotId: string | null = null;

const HINT_LABEL = ["Give me a hint", "Show me where", "No more hints"] as const;

function soundIsOff(): boolean {
  return getAudioProbe()?.muted() ?? false;
}

function dealRound(catalog: CampGameCatalog): HideAndSeekState | null {
  const pick = selectHidingSpot(catalog, { previousSpotId: lastSpotId });
  if (!pick.ok) return null;
  const started = startHideAndSeek({
    setting: pick.setting,
    friend: pick.friend,
    spot: pick.spot,
    reducedMotion: reducedMotion(),
    soundOff: soundIsOff(),
  });
  if (!started.ok) return null;
  lastSpotId = pick.spot.id;
  return started.state;
}

export function HideAndSeekRound({ catalog }: { catalog: CampGameCatalog }): ReactElement {
  const [state, setState] = useState<HideAndSeekState | null>(() => dealRound(catalog));
  const [aspect, setAspect] = useState(PAINTING_ASPECT);
  const sceneRef = useRef<HTMLDivElement>(null);
  const hasRound = state !== null;

  // Keep the round's viewport current: a resize or a rotation moves the
  // painting, never the spot, the misses or the hints.
  useEffect(() => {
    const el = sceneRef.current;
    if (!el) return undefined;
    const measure = (): void => {
      const box = el.getBoundingClientRect();
      setState((s) => (s ? resizeHideAndSeek(s, { width: box.width, height: box.height }) : s));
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
      <p className="hide-seek__none" role="status">
        Your buddy needs a familiar place to hide. Visit somewhere new, then come back and play.
      </p>
    );
  }

  const view = seekerView(state);
  const found = state.phase === "found";
  const searching = state.phase === "searching";
  const viewport = state.viewport;
  const layout = viewport ? spotLayout(state.spot, viewport, aspect) : null;
  const area = viewport && view.hintArea ? boxToViewport(view.hintArea, viewport, aspect) : null;
  const painting = paintingFor(state.setting.id);

  const onTap = (event: MouseEvent<HTMLDivElement>): void => {
    if (state.phase !== "searching") return;
    const box = event.currentTarget.getBoundingClientRect();
    const point = viewportToPainting(
      { x: event.clientX - box.left, y: event.clientY - box.top },
      { width: box.width, height: box.height },
      aspect,
    );
    const next = tapHideAndSeek(state, point);
    setState(next);
    if (next.phase === "found" && !state.soundOff) cue("gem-pickup");
  };

  const hint = (): void => {
    const next = requestHint(state);
    setState(next);
    if (next !== state && !state.soundOff) cue("chime-echo");
  };

  const hintLabel = HINT_LABEL[view.hintLevel];
  const name = state.friend.name || "your buddy";

  return (
    <div className={`hide-seek${state.reducedMotion ? " hide-seek--still" : ""}`} data-phase={state.phase} data-testid="hide-and-seek">
      <div className="hide-seek__find">
        {state.friend.art ? <img className="hide-seek__friend-art" src={state.friend.art} alt="" aria-hidden="true" /> : null}
        <p className="hide-seek__title">{`Find ${name}!`}</p>
      </div>

      <div
        ref={sceneRef}
        className="hide-seek__scene"
        onClick={onTap}
        aria-label={`The painting of ${state.setting.name || "this place"}. Tap to look for ${name}.`}
        data-testid="hide-seek-scene"
      >
        {painting ? (
          <img
            className="hide-seek__painting"
            src={painting}
            alt=""
            onLoad={(e) => {
              const { naturalWidth, naturalHeight } = e.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) setAspect(naturalWidth / naturalHeight);
            }}
          />
        ) : null}

        {layout && searching && state.friend.art ? (
          <img
            className="hide-seek__peek"
            src={state.friend.art}
            alt=""
            aria-hidden="true"
            data-testid="hide-seek-peek"
            style={{
              left: layout.figure.left,
              top: layout.figure.top,
              width: layout.figure.width,
              height: layout.figure.height,
              clipPath: `inset(${layout.figure.hiddenShare * 100}% 0 0 0)`,
            }}
          />
        ) : null}

        {layout && found && state.friend.art ? (
          <img
            className="hide-seek__found"
            src={state.friend.art}
            alt=""
            aria-hidden="true"
            data-testid="hide-seek-found"
            style={{ left: layout.figure.left, top: layout.figure.top, width: layout.figure.width, height: layout.figure.height }}
          />
        ) : null}

        {area ? (
          <div
            className="hide-seek__area"
            data-testid="hide-seek-area"
            style={{ left: area.left, top: area.top, width: area.width, height: area.height }}
          />
        ) : null}

        {layout && view.revealedSpot ? (
          <div
            className="hide-seek__ring"
            data-testid="hide-seek-ring"
            style={{ left: layout.ring.left, top: layout.ring.top, width: layout.ring.width, height: layout.ring.height }}
          />
        ) : null}
      </div>

      <p className="hide-seek__feedback" role="status" aria-live="polite" data-testid="hide-seek-feedback">
        {view.feedback}
      </p>

      {searching ? (
        <button
          type="button"
          className="hide-seek__hint kad-tap kad-focusable"
          onClick={hint}
          disabled={view.hintLevel >= 2}
        >
          {hintLabel}
        </button>
      ) : null}
    </div>
  );
}
