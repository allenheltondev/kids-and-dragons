/**
 * A round of Creature Concentration (#812). Every start and replay mounts a
 * fresh one (camp-games-shell.tsx), which deals a freshly shuffled board.
 * Nothing runs on a timer: a mismatch stays up until the child turns it back.
 */

import { useReducer, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon } from "../screens/icons";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  boardSizes, concentrationPictures, concentrationReduce, dealDeck, MIN_PAIRS, newRound,
  type ConcentrationState,
} from "./concentration";
import "./concentration.css";

/** The board size last chosen, for the life of the page, so "Play again" keeps it. */
let chosenPairs: number = MIN_PAIRS;

/** Columns for each board size: at most four across, so a card stays tappable on a phone. */
const columnsFor = (cards: number): number => (cards >= 16 ? 4 : 3);

function Face({ entry }: { entry: CampGameEntry }): ReactElement {
  const [broken, setBroken] = useState(false);
  // A picture that will not load (not saved for offline) shows its name, so the pair can still be told.
  if (entry.art && !broken) {
    return <img className="concentration__picture" src={entry.art} alt="" draggable={false} onError={() => setBroken(true)} />;
  }
  if (!entry.art && entry.icon) return <Icon name={entry.icon} size="70%" />;
  return <span className="concentration__word">{entry.name}</span>;
}

function words({ deck, up, matched }: ConcentrationState): string {
  if (matched.length === deck.length) return "You found every pair! Tap Play again for a new shuffle.";
  const names = up.map((index) => deck[index]!.entry.name);
  if (names.length === 2) return `${names[0]} and ${names[1]} are not the same. Take a good look.`;
  if (names.length === 1) return `${names[0]}. Pick one more card.`;
  return matched.length > 0 ? `${matched.length / 2} of ${deck.length / 2} pairs found. Pick a card.` : "Pick a card.";
}

export function ConcentrationGame({
  catalog,
  random = Math.random,
}: {
  catalog: CampGameCatalog;
  random?: () => number;
}): ReactElement {
  const pictures = concentrationPictures(catalog);
  const sizes = boardSizes(pictures.length);
  const [pairs, setPairs] = useState(() => sizes.filter((size) => size <= chosenPairs).at(-1) ?? MIN_PAIRS);
  // Dealt once: a catalog that grows mid-round never moves the cards.
  const [state, dispatch] = useReducer(concentrationReduce, undefined, () => newRound(dealDeck(pictures, pairs, random)));
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const { deck, up, matched } = state;

  if (deck.length === 0) {
    return <p className="concentration__status">Find a few more pictures on your adventures, then come back and play.</p>;
  }

  const columns = columnsFor(deck.length);
  const choose = (size: number): void => {
    chosenPairs = size;
    setPairs(size);
    dispatch({ type: "deal", deck: dealDeck(pictures, size, random) });
  };
  const turnBack = (): void => {
    // The button goes away with this tap; a keyboard or remote lands back on the board.
    cards.current[up[0]!]?.focus();
    dispatch({ type: "turn-back" });
  };

  return (
    <div className="concentration">
      <ul
        className="concentration__board"
        aria-label="Cards"
        style={{ "--columns": columns, "--rows": deck.length / columns } as CSSProperties}
      >
        {deck.map((card, index) => {
          const paired = matched.includes(index);
          const faceUp = paired || up.includes(index);
          // A face-down card says only where it is: no name, no picture.
          const label = faceUp
            ? `Card ${index + 1}: ${card.entry.name}${paired ? ", matched" : ""}`
            : `Card ${index + 1}, face down`;
          return (
            <li key={index}>
              <button
                ref={(element) => { cards.current[index] = element; }}
                type="button"
                className={`concentration__card kad-focusable${faceUp ? " is-up" : ""}${paired ? " is-matched" : ""}`}
                aria-label={label}
                onClick={() => dispatch({ type: "flip", index })}
              >
                <span className="concentration__face" aria-hidden="true">
                  {faceUp ? <Face entry={card.entry} /> : <span className="concentration__back">?</span>}
                </span>
                {paired ? <Icon name="check" className="concentration__tick" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="concentration__status" role="status" aria-live="polite">{words(state)}</p>
      <div className="concentration__action">
        {up.length === 2 ? (
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={turnBack}>
            Turn them back over
          </button>
        ) : null}
      </div>
      {sizes.length > 1 ? (
        <div className="concentration__sizes" role="group" aria-label="Board size">
          {sizes.map((size) => (
            <button
              key={size}
              type="button"
              className="camp-games__button concentration__size kad-tap kad-focusable"
              aria-pressed={size === pairs}
              onClick={() => { if (size !== pairs) choose(size); }}
            >
              {`${size} pairs`}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
