/**
 * Hide and Seek round UI (#806). The painting is the board: the child taps
 * where they think their buddy is hiding. The round logic lives in
 * `hide-and-seek.ts`; this component only draws the view and forwards taps.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameRoundProps } from "./camp-games-shell";
import { selectHidingSpot } from "./hiding-spots";
import {
  exitHideAndSeek,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
} from "./hide-and-seek";
import "./hide-and-seek.css";

/** Read the viewport size; used to realign tap targets on rotation. */
function viewportOf(element: HTMLElement | null): { width: number; height: number } | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? { width: rect.width, height: rect.height } : null;
}

export function HideAndSeekRound({ catalog, round, onReplay, onExit }: CampGameRoundProps): ReactElement | null {
  const boardRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<HideAndSeekState | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  // Deal a fresh round whenever the shell remounts us (start or replay).
  useEffect(() => {
    const picked = selectHidingSpot(catalog);
    if (!picked.ok) {
      setStartError(
        picked.reason === "no-visited-setting"
          ? "Visit a place on your adventures first, then come back to play."
          : "Make a friend on your adventures first, then come back to play.",
      );
      setState(null);
      return;
    }
    setStartError(null);
    const started = startHideAndSeek({
      setting: picked.setting,
      friend: picked.friend,
      spot: picked.spot,
    });
    if (!started.ok) {
      setStartError("This round could not start. Please try again.");
      setState(null);
      return;
    }
    const viewport = viewportOf(boardRef.current);
    setState(viewport ? resizeHideAndSeek(started.state, viewport) : started.state);
  }, [catalog, round]);

  // Keep tap targets aligned when the viewport changes (rotation, resize).
  useEffect(() => {
    if (!state) return;
    const element = boardRef.current;
    if (!element) return;
    const update = (): void => {
      const viewport = viewportOf(element);
      if (viewport) setState((current) => (current ? resizeHideAndSeek(current, viewport) : current));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [state !== null]);

  const view = useMemo(() => (state ? seekerView(state) : null), [state]);

  if (startError) {
    return (
      <div className="hide-and-seek" data-testid="hide-and-seek">
        <p className="hide-and-seek__feedback" role="status">{startError}</p>
        <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={onExit}>
          Back to camp
        </button>
      </div>
    );
  }
  if (!state || !view) return null;

  const onTap = (event: React.MouseEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    setState((current) => (current ? tapHideAndSeek(current, { x, y }) : current));
  };

  const onHint = (): void => setState((current) => (current ? requestHint(current) : current));
  const onPlayAgain = (): void => {
    const picked = selectHidingSpot(catalog);
    if (!picked.ok) return;
    setState((current) =>
      current ? replayHideAndSeek(current, { setting: picked.setting, friend: picked.friend, spot: picked.spot }) : current,
    );
    onReplay();
  };

  return (
    <div className="hide-and-seek" data-testid="hide-and-seek">
      <p className="hide-and-seek__goal">
        Find <strong>{view.friend.name}</strong> hiding in {view.setting.name}!
      </p>
      <div
        ref={boardRef}
        className="hide-and-seek__board"
        data-testid="hide-and-seek-board"
        role="button"
        tabIndex={0}
        aria-label={`Search the painting of ${view.setting.name} for ${view.friend.name}`}
        onClick={onTap}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setState((current) =>
              current ? tapHideAndSeek(current, { x: current.spot.x, y: current.spot.y }) : current,
            );
          }
        }}
      >
        <img className="hide-and-seek__painting" src={view.setting.art ?? ""} alt="" aria-hidden="true" />
        {view.phase === "found" ? (
          <img className="hide-and-seek__friend" src={view.friend.art ?? ""} alt={view.friend.name} />
        ) : null}
      </div>
      <p className="hide-and-seek__feedback" role="status" data-testid="hide-and-seek-feedback">
        {view.feedback}
      </p>
      <div className="hide-and-seek__controls">
        {view.phase === "searching" && view.hintLevel < 2 ? (
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={onHint}>
            Hint
          </button>
        ) : null}
        {view.canReplay ? (
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={onPlayAgain}>
            Play again
          </button>
        ) : null}
        <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={onExit}>
          Back to camp
        </button>
      </div>
    </div>
  );
}
