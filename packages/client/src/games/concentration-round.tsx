/**
 * Creature Concentration round (#812, epic #801): the board a child plays.
 *
 * The pure deck core (concentration.ts) owns the rules; this component only
 * draws the state and sends taps to it. The shell owns starting, replaying
 * and leaving the round, so this draws just the board and its status.
 *
 *   - Face-down cards hide their picture's name from assistive technology:
 *     the label says only "face-down card", never what is under it.
 *   - A mismatched pair stays face-up until the child has had a moment to
 *     compare them; a timer then settles it (turns both back over). The
 *     timer is cleaned up on unmount, so replay and exit never leave a
 *     pending flip behind (the shell remounts the round on a fresh key).
 *   - Matched pairs stay visible for the rest of the round.
 *   - The board is a responsive grid that fits a phone: cards shrink to the
 *     width available, never overflow sideways.
 *
 * Nothing here writes: play never edits the real camp.
 */

import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameRoundProps } from "./camp-games-shell";
import {
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
  type ConcentrationState,
} from "./concentration";
import "./concentration.css";

/** How long a mismatched pair stays face-up for the child to compare, in ms. */
const COMPARE_MS = 1600;

/** How many pairs a board deals, growing as the household's discoveries allow. */
export function pairsFor(pictureCount: number): number {
  if (pictureCount >= 8) return 6;
  if (pictureCount >= 6) return 4;
  return 3;
}

export function ConcentrationRound({
  catalog,
  random,
}: CampGameRoundProps & { random?: () => number }): ReactElement {
  const pictures = catalog.pictures;
  const pairs = pairsFor(pictures.length);

  const [state, setState] = useState<ConcentrationState>(() => {
    const dealt = dealConcentration(pictures, pairs, random);
    if (!dealt.ok) {
      // The shell's availability check should have prevented this; draw a
      // friendly note rather than crash if the catalog changed underneath.
      return { cards: [], faceUp: [], matched: [] };
    }
    return dealt.state;
  });

  // The timer that settles a compared mismatch. Cleared on unmount and
  // whenever a new flip supersedes it.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    };
  }, []);

  // When two cards are face-up and do not match, give the child a moment to
  // compare them, then turn them back over.
  useEffect(() => {
    if (state.faceUp.length !== 2) return;
    const [a, b] = state.faceUp;
    const first = state.cards[a!]?.picture.id;
    const second = state.cards[b!]?.picture.id;
    if (first === second) return; // a match: nothing to settle
    settleTimer.current = setTimeout(() => {
      setState((current) => settleConcentration(current));
      settleTimer.current = null;
    }, COMPARE_MS);
    return () => {
      if (settleTimer.current !== null) {
        clearTimeout(settleTimer.current);
        settleTimer.current = null;
      }
    };
  }, [state]);

  const complete = concentrationComplete(state);
  const matchedCount = state.matched.length;
  const totalPairs = new Set(state.cards.map((c) => c.picture.id)).size;

  const tap = (index: number): void => {
    setState((current) => flipConcentration(current, index));
  };

  if (state.cards.length === 0) {
    return (
      <div className="concentration">
        <p className="concentration__note" role="status">
          Find a few more pictures on your adventures, then come back and play.
        </p>
      </div>
    );
  }

  return (
    <div className="concentration">
      <p className="concentration__status" role="status" aria-live="polite" data-testid="concentration-status">
        {complete
          ? "You found every pair!"
          : `Pairs found: ${matchedCount} of ${totalPairs}`}
      </p>
      <ul className="concentration__board" data-testid="concentration-board">
        {state.cards.map((card, index) => {
          const isMatched = state.matched.includes(card.picture.id);
          const isFaceUp = state.faceUp.includes(index) || isMatched;
          // Face-down cards never name their picture to assistive technology.
          const label = isFaceUp
            ? `${card.picture.name}${isMatched ? ", matched" : ", face up"}`
            : "Face-down card";
          return (
            <li key={card.key} className="concentration__cell">
              <button
                type="button"
                className={`concentration__card kad-tap kad-focusable${isFaceUp ? " is-up" : ""}${isMatched ? " is-matched" : ""}`}
                aria-label={label}
                aria-pressed={isFaceUp}
                disabled={isMatched}
                data-testid={`concentration-card-${index}`}
                onClick={() => tap(index)}
              >
                {isFaceUp && card.picture.art ? (
                  <img className="concentration__art" src={card.picture.art} alt="" aria-hidden="true" />
                ) : (
                  <span className="concentration__back" aria-hidden="true">
                    ?
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {complete ? (
        <p className="concentration__done" role="status">
          Well played! Tap Play again for a new shuffle.
        </p>
      ) : null}
    </div>
  );
}
