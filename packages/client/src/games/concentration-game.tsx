/**
 * A round of Creature Concentration (#812): the board over the pure rules in
 * concentration.ts. The shell (#803) owns starting, replaying and leaving; a
 * replay remounts this, which shuffles a new deal.
 *
 * No timers (spec §11): a mismatch stays up until the child turns it back.
 * A face-down card has no picture and no name in the page at all.
 */

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon } from "../screens/icons";
import {
  concentrationComplete,
  dealConcentration,
  distinctPictures,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";
import "./concentration-game.css";

/** Board sizes in pairs, smallest first, and how many columns each is laid in. */
const BOARDS = [
  { pairs: 3, columns: 3 },
  { pairs: 6, columns: 3 },
  { pairs: 8, columns: 4 },
] as const;

/** The smallest board: what the shell asks for before the game can be started. */
export const CONCENTRATION_MIN_PAIRS = BOARDS[0].pairs;

/** The board size last picked, for the life of the page: a replay keeps it. */
let chosenPairs: number = CONCENTRATION_MIN_PAIRS;

export function ConcentrationGame({
  pictures,
  random,
}: {
  pictures: readonly ConcentrationPicture[];
  random?: () => number;
}): ReactElement {
  const root = useRef<HTMLDivElement | null>(null);
  const have = distinctPictures(pictures).length;
  const offered = BOARDS.filter((board) => board.pairs <= have);
  const deal = (pairs: number): ConcentrationState | null => {
    const dealt = dealConcentration(pictures, pairs, random);
    return dealt.ok ? dealt.state : null;
  };
  const [state, setState] = useState(() =>
    deal(offered.filter((board) => board.pairs <= chosenPairs).pop()?.pairs ?? CONCENTRATION_MIN_PAIRS),
  );
  const [broken, setBroken] = useState<readonly string[]>([]);

  // The round replaces the picker low on the camp page: bring the board into view.
  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  if (!state) {
    return (
      <p className="concentration__status" role="status">
        Find a few more pictures on your adventures, then come back and play.
      </p>
    );
  }

  const pairs = state.cards.length / 2;
  const columns = BOARDS.find((board) => board.pairs === pairs)!.columns;
  const comparing = state.faceUp.length === 2;
  const status = concentrationComplete(state)
    ? "You found every pair! Tap Play again to shuffle."
    : comparing
      ? "Those two do not match. Take a good look, then turn them back."
      : state.faceUp.length === 1
        ? "Now find its partner."
        : state.matched.length > 0
          ? `Pairs found: ${state.matched.length} of ${pairs}.`
          : "Turn over two cards to find a pair.";

  const choose = (size: number): void => {
    if (size === pairs) return; // a second tap on the open size keeps the board
    chosenPairs = size;
    setState(deal(size));
  };

  return (
    <div ref={root} className="concentration">
      {offered.length > 1 ? (
        <div className="concentration__sizes" role="radiogroup" aria-label="Board size">
          {offered.map((board) => (
            <button
              key={board.pairs}
              type="button"
              role="radio"
              aria-checked={board.pairs === pairs}
              className="concentration__size kad-tap kad-focusable"
              onClick={() => choose(board.pairs)}
            >
              {`${board.pairs * 2} cards`}
            </button>
          ))}
        </div>
      ) : null}

      <ul
        className="concentration__board"
        style={{ "--columns": columns, "--rows": state.cards.length / columns } as CSSProperties}
      >
        {state.cards.map(({ key, picture }, index) => {
          const matched = state.matched.includes(picture.id);
          const up = matched || state.faceUp.includes(index);
          const art = picture.art && !broken.includes(picture.art) ? picture.art : null;
          const place = `Card ${index + 1} of ${state.cards.length}`;
          return (
            <li key={key}>
              <button
                type="button"
                className={`concentration__card kad-focusable${up ? " is-up" : ""}${matched ? " is-matched" : ""}`}
                aria-label={up ? `${place}: ${picture.name}${matched ? ", matched" : ""}` : `${place}, face down`}
                aria-disabled={up || comparing}
                // Functional update: quick taps are each judged against the board the last one left.
                onClick={() => setState((now) => (now ? flipConcentration(now, index) : now))}
              >
                {!up ? (
                  <Icon name="star" className="concentration__back" />
                ) : art ? (
                  <img
                    className="concentration__art"
                    src={art}
                    alt=""
                    draggable={false}
                    onError={() => setBroken((list) => [...list, art])}
                  />
                ) : (
                  <span className="concentration__words">
                    {picture.icon ? <Icon name={picture.icon} size="1.8em" /> : null}
                    <span>{picture.name}</span>
                  </span>
                )}
                {matched ? <Icon name="check" className="concentration__tick" /> : null}
              </button>
            </li>
          );
        })}
      </ul>

      <p className="concentration__status" role="status">{status}</p>
      {comparing ? (
        <button
          type="button"
          className="concentration__settle kad-tap kad-focusable"
          onClick={() => setState((now) => (now ? settleConcentration(now) : now))}
        >
          <Icon name="back" />
          <span>Turn them back</span>
        </button>
      ) : null}
    </div>
  );
}
