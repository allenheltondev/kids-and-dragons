/**
 * The Hide and Seek round on screen (#806): the child is shown whom to find,
 * then searches the painting by tapping. The rules are in hide-and-seek.ts;
 * this file only draws the picture and turns taps, hints and resizes into the
 * state's own events.
 *
 * The picture is shown whole (letterboxed, never cropped), so every hiding
 * place stays on screen on a phone held upright. Taps are read in the picture's
 * own coordinates, so a tap counts the same wherever the picture sits. Taps on
 * the bars round the picture count for nothing. Every event is also written
 * in the feedback line, so the round works with the sound off and with reduced
 * motion on, where the picture only changes without animation.
 *
 * Nothing here writes to the camp or the book, and nothing runs on a timer,
 * so leaving the round (the shell remounts it) leaves nothing pending.
 */
import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactElement } from "react";
import { reducedMotion } from "../a11y/prefs";
import { cue, getAudioProbe, type CueId } from "../audio/cue";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  DEFAULT_VIEWPORT,
  figurePlacement,
  paintingBoxToScreen,
  paintingToScreen,
  requestHint,
  resizeHideAndSeek,
  screenToPainting,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
  type Viewport,
} from "./hide-and-seek";
import { HIDING_SETTINGS, selectHidingSpot, type SelectSpotResult } from "./hiding-spots";
import "./hide-and-seek.css";

/** The spot the last round hid the friend in, so a replay does not hand the same spot back. */
let lastSpotId: string | null = null;

const DEFAULT_ASPECT = 16 / 9;

export interface HideAndSeekRoundProps {
  catalog: CampGameCatalog;
  round: number;
  onReplay: () => void;
  onExit: () => void;
  /** Picks the round's setting, friend and spot. Tests pass a fixed one. */
  choose?: (catalog: CampGameCatalog) => SelectSpotResult;
}

const chooseDefault = (catalog: CampGameCatalog): SelectSpotResult =>
  selectHidingSpot(catalog, { previousSpotId: lastSpotId });

function startRound(choice: SelectSpotResult): HideAndSeekState | null {
  if (!choice.ok) return null;
  const started = startHideAndSeek({
    setting: choice.setting,
    friend: choice.friend,
    spot: choice.spot,
    reducedMotion: reducedMotion(),
    soundOff: getAudioProbe()?.muted() ?? false,
  });
  return started.ok ? started.state : null;
}

const pct = (n: number): string => `${n * 100}%`;

export function HideAndSeekRound({ catalog, onReplay, choose = chooseDefault }: HideAndSeekRoundProps): ReactElement {
  const [game, setGame] = useState<HideAndSeekState | null>(() => startRound(choose(catalog)));
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const frame = useRef<HTMLDivElement>(null);
  const hasRound = game !== null;

  // Remember this round's spot for the next replay, once it is on screen.
  const spotId = game?.spot.id ?? null;
  useEffect(() => {
    if (spotId !== null) lastSpotId = spotId;
  }, [spotId]);

  // The picture follows the screen: a resize or a rotation keeps the spot and the progress.
  useEffect(() => {
    const el = frame.current;
    if (!el) return undefined;
    const measure = (): void => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setGame((g) => (g ? resizeHideAndSeek(g, { width, height }) : g));
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [hasRound]);

  if (game === null) {
    return (
      <div className="hide-seek" data-testid="hide-seek-round">
        <p className="hide-seek__note">Visit a familiar place with your buddy first, then come back and play.</p>
      </div>
    );
  }

  const view = seekerView(game);
  const setting = HIDING_SETTINGS.find((s) => s.settingId === game.setting.id);
  const viewport: Viewport = game.viewport ?? DEFAULT_VIEWPORT;
  const figure = figurePlacement(game.spot, viewport, aspect);
  const play = (id: CueId): void => {
    if (!game.soundOff) cue(id);
  };

  const onPicture = (event: MouseEvent<HTMLDivElement>): void => {
    if (game.phase !== "searching") return;
    const box = event.currentTarget.getBoundingClientRect();
    const point = screenToPainting(
      { width: box.width, height: box.height },
      { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height },
      aspect,
    );
    if (!point) return; // the bars round the picture: nothing to find there
    const next = tapHideAndSeek(game, point);
    if (next === game) return;
    play(next.phase === "found" ? "catch" : "tap");
    setGame(next);
  };

  const hint = (): void => {
    const next = requestHint(game);
    if (next === game) return;
    play("page-turn");
    setGame(next);
  };

  const hintLabel = view.hintLevel === 0 ? "A little hint" : "Show me where";
  const canHint = view.phase === "searching" && view.hintLevel < 2;
  const areaBox = view.hintArea ? paintingBoxToScreen(viewport, view.hintArea, aspect) : null;
  const ring = view.revealedSpot && view.phase === "searching"
    ? paintingToScreen(viewport, view.revealedSpot, aspect)
    : null;
  const found = view.phase === "found";

  return (
    <div className="hide-seek" data-testid="hide-seek-round" data-phase={view.phase}>
      <div className="hide-seek__who">
        {game.friend.art ? (
          <img className="hide-seek__who-art" src={game.friend.art} alt="" aria-hidden="true" draggable={false} />
        ) : null}
        <p className="hide-seek__who-text">
          Find <strong>{game.friend.name}</strong>
        </p>
      </div>

      <div
        ref={frame}
        className="hide-seek__picture-frame"
        data-testid="hide-seek-picture"
        onClick={onPicture}
        role="presentation"
      >
        {setting ? (
          <img
            className="hide-seek__picture"
            src={setting.art}
            alt={view.setting.name}
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) setAspect(naturalWidth / naturalHeight);
            }}
          />
        ) : null}

        {areaBox ? (
          <div
            className="hide-seek__area"
            data-testid="hide-seek-area"
            style={{ left: pct(areaBox.left), top: pct(areaBox.top), width: pct(areaBox.width), height: pct(areaBox.height) }}
          />
        ) : null}

        {game.friend.art ? (
          <img
            className={`hide-seek__friend${found ? " is-found" : ""}`}
            src={game.friend.art}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{
              left: pct(figure.left),
              top: pct(figure.top),
              width: pct(figure.width),
              height: pct(figure.height),
              clipPath: found ? "none" : `inset(0 0 ${pct(figure.clipBottom)} 0)`,
            }}
          />
        ) : null}

        {ring ? (
          <div
            className="hide-seek__ring"
            data-testid="hide-seek-ring"
            style={{ left: pct(ring.x), top: pct(ring.y) }}
          />
        ) : null}
      </div>

      <p className="hide-seek__feedback" role="status" aria-live="polite" data-testid="hide-seek-feedback">
        {view.feedback}
      </p>

      <div className="hide-seek__controls">
        <button
          type="button"
          className="hide-seek__button kad-tap kad-focusable"
          onClick={hint}
          disabled={!canHint}
        >
          {view.hintLevel >= 2 ? "No more hints" : hintLabel}
        </button>
        {view.canReplay ? (
          <button type="button" className="hide-seek__button kad-tap kad-focusable" onClick={onReplay}>
            Another round
          </button>
        ) : null}
      </div>
    </div>
  );
}
