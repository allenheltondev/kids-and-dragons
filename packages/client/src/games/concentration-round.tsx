/**
 * The Creature Concentration round (#812, epic #801): a phone-first grid of
 * face-down cards over the pure core in `./concentration`.
 *
 *   - Face-down cards hide their picture and their name: the assistive label
 *     says only "card", never what is under it.
 *   - Face-up and matched cards show the picture and name.
 *   - A mismatch stays face up until the child has compared the two; a short
 *     timer then settles it (turns both back over). Extra taps during the
 *     comparison are ignored by the core.
 *   - The board is a responsive grid that fits a phone screen.
 *
 * Nothing here writes: play never edits the real camp.
 */

import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameRoundProps } from "./camp-games-shell";
import {
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
} from "./concentration";
import type { ConcentrationState } from "./concentration";
import "./concentration-round.css";

/** How long a compared mismatch stays visible before turning back over. */
const MISMATCH_MS = 1200;

/** How many pairs a round deals, grown as the household's discoveries allow. */
function pairsFor(pictureCount: number): number {
  if (pictureCount >= 8) return 6;
  if (pictureCount >= 6) return 4;
  return 3;
}

export function ConcentrationRound({ catalog }: CampGameRoundProps): ReactElement {
  const pictures = catalog.pictures;
  const pairs = pairsFor(pictures.length);
  const [state, setState] = useState<ConcentrationState | null>(() => {
    const dealt = dealConcentration(pictures, pairs);
    return dealt.ok ? dealt.state : null;
  });

  // A compared mismatch turns back over after the child has had a moment.
  useEffect(() => {
    if (!state || state.faceUp.length !== 2) return;
    const timer = setTimeout(() => {
      setState((current) => (current ? settleConcentration(current) : current));
    }, MISMATCH_MS);
    return () => { clearTimeout(timer); };
  }, [state]);

  if (!state) {
    return (
      <div className="concentration__note" role="status">
        <p>Find a few more pictures on your adventures, then come back and play.</p>
      </div>
    );
  }

  const complete = concentrationComplete(state);
  const comparing = state.faceUp.length === 2;

  const flip = (index: number): void => {
    setState((current) => (current ? flipConcentration(current, index) : current));
  };

  return (
    <div className="concentration">
      {complete ? (
        <p className="concentration__done" role="status">
          You found every pair!
        </p>
      ) : null}
      <ul
        className="concentration__board"
        data-testid="concentration-board"
        aria-label="Memory cards"
        data-comparing={comparing}
      >
        {state.cards.map((card, index) => {
          const isUp = state.faceUp.includes(index);
          const isMatched = state.matched.includes(card.picture.id);
          const visible = isUp || isMatched;
          return (
            <li key={card.key} className="concentration__cell">
              <button
                type="button"
                className="concentration__card kad-tap kad-focusable"
                data-testid={`concentration-card-${index}`}
                data-face-up={visible}
                data-matched={isMatched}
                disabled={isMatched || comparing}
                aria-label={
                  visible
                    ? `${card.picture.name}${isMatched ? ", matched" : ""}`
                    : "Face-down card"
                }
                onClick={() => { flip(index); }}
              >
                {visible && card.picture.art ? (
                  <img
                    className="concentration__art"
                    src={card.picture.art}
                    alt=""
                    aria-hidden="true"
                  />
                ) : null}
                <span className="concentration__name" aria-hidden={!visible}>
                  {visible ? card.picture.name : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
