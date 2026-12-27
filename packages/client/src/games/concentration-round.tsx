/**
 * A round of Creature Concentration (#812): tap two cards, keep the pairs.
 *
 * A mismatch stays up until the child taps to turn it back, so there is no
 * clock to race and nothing pending to clean up. A face-down card draws no
 * picture and no name, so neither a screen reader nor the page holds the
 * answer. The shell's "Play again" remounts the round, which deals afresh.
 * Nothing here writes anything.
 */

import { useEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon } from "../screens/icons";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameRoundProps } from "./camp-games-shell";
import {
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
  type ConcentrationCard,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";
import "./concentration-round.css";

/** Board sizes, smallest first: a bigger one is offered once there are pictures enough. */
export const CONCENTRATION_BOARDS = [
  { pairs: 3, label: "Small", columns: 3 },
  { pairs: 6, label: "Medium", columns: 4 },
  { pairs: 8, label: "Big", columns: 4 },
] as const;

/** The board last picked by each hero and crew, so "Play again" keeps its size. In memory only. */
const pickedBoards = new Map<string, number>();

/**
 * The catalog's pictures, one per distinct image already. Ids are only unique
 * within a kind (a friend and a find may share one), so the kind goes in.
 */
function picturePool(catalog: CampGameCatalog): ConcentrationPicture[] {
  return catalog.pictures.map(({ kind, id, name, art, icon }) => ({
    id: `${kind}:${id}`,
    name,
    art,
    ...(icon ? { icon } : {}),
  }));
}

function deal(pool: ConcentrationPicture[], pairs: number): ConcentrationState | null {
  const dealt = dealConcentration(pool, pairs);
  return dealt.ok ? dealt.state : null;
}

interface Table {
  state: ConcentrationState | null;
  message: string;
}

type Move =
  | { type: "flip"; index: number }
  | { type: "settle" }
  | { type: "deal"; state: ConcentrationState | null };

const WELCOME = "Turn over two cards to find a pair.";

function play(table: Table, move: Move): Table {
  if (move.type === "deal") return { state: move.state, message: WELCOME };
  const { state } = table;
  if (!state) return table;
  if (move.type === "settle") {
    const settled = settleConcentration(state);
    return settled === state ? table : { state: settled, message: "Try two more cards." };
  }
  const next = flipConcentration(state, move.index);
  if (next === state) return table;
  const name = (index: number): string => next.cards[index]!.picture.name;
  const message = next.matched.length > state.matched.length
    ? concentrationComplete(next)
      ? "You found every pair!"
      : `You matched ${name(move.index)}!`
    : next.faceUp.length === 2
      ? `${name(next.faceUp[0]!)} and ${name(next.faceUp[1]!)} do not match. Take a good look.`
      : `${name(move.index)}. Now find its pair.`;
  return { state: next, message };
}

/** What a turned-up card shows: its picture, or its icon and name, or its name alone. */
function CardFace({ picture }: { picture: ConcentrationPicture }): ReactElement {
  const [broken, setBroken] = useState(false);
  if (picture.art && !broken) {
    return <img className="concentration__art" src={picture.art} alt="" draggable={false} onError={() => setBroken(true)} />;
  }
  return (
    <span className="concentration__word" aria-hidden="true">
      {picture.icon ? <Icon name={picture.icon} size="2em" /> : null}
      <span>{picture.name}</span>
    </span>
  );
}

function cardLabel(card: ConcentrationCard, index: number, up: boolean, matched: boolean): string {
  const place = `Card ${index + 1}`;
  if (matched) return `${place}, ${card.picture.name}, matched`;
  return up ? `${place}, ${card.picture.name}, face up` : `${place}, face down`;
}

export function ConcentrationRound({ catalog, onReplay }: CampGameRoundProps): ReactElement {
  const [pool] = useState(() => picturePool(catalog));
  const boards = CONCENTRATION_BOARDS.filter((board) => board.pairs <= pool.length);
  const sizeKey = `${catalog.heroId ?? ""}:${catalog.crewId ?? ""}`;
  const [pairs, setPairs] = useState<number>(() => {
    const picked = pickedBoards.get(sizeKey);
    return boards.find((board) => board.pairs === picked)?.pairs ?? CONCENTRATION_BOARDS[0].pairs;
  });
  const [{ state, message }, move] = useReducer(play, null, (): Table => ({ state: deal(pool, pairs), message: WELCOME }));
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const turnBack = useRef<HTMLButtonElement | null>(null);
  const comparing = state?.faceUp.length === 2;

  // On a short screen the button may sit below the board: bring it into view.
  useEffect(() => {
    if (comparing) turnBack.current?.scrollIntoView?.({ block: "nearest" });
  }, [comparing]);

  if (!state) {
    return <p className="concentration__message">Find a few more pictures on your adventures, then come back and play.</p>;
  }

  const columns = (CONCENTRATION_BOARDS.find((board) => board.pairs === pairs) ?? CONCENTRATION_BOARDS[0]).columns;
  const boardStyle = { "--columns": columns, "--rows": Math.ceil(state.cards.length / columns) } as CSSProperties;

  const pickBoard = (next: number): void => {
    if (next === pairs) return;
    pickedBoards.set(sizeKey, next);
    setPairs(next);
    move({ type: "deal", state: deal(pool, next) });
  };

  const settle = (): void => {
    // The button goes away: leave focus on the last card turned, not nowhere.
    cards.current[state.faceUp[1] ?? 0]?.focus();
    move({ type: "settle" });
  };

  return (
    <div className="concentration">
      {boards.length > 1 ? (
        <div className="concentration__sizes" role="radiogroup" aria-label="Board size">
          {boards.map((board) => (
            <button
              key={board.pairs}
              type="button"
              role="radio"
              aria-checked={board.pairs === pairs}
              className="concentration__button kad-tap kad-focusable"
              onClick={() => pickBoard(board.pairs)}
            >
              {`${board.label}: ${board.pairs * 2} cards`}
            </button>
          ))}
        </div>
      ) : null}

      <ul className="concentration__board" style={boardStyle} aria-label="Cards">
        {state.cards.map((card, index) => {
          const matched = state.matched.includes(card.picture.id);
          const up = matched || state.faceUp.includes(index);
          return (
            <li key={card.key}>
              <button
                ref={(el) => { cards.current[index] = el; }}
                type="button"
                className={`concentration__card kad-focusable${up ? " is-up" : ""}${matched ? " is-matched" : ""}`}
                aria-label={cardLabel(card, index, up, matched)}
                // Not `disabled`, which would drop focus from the card just tapped.
                aria-disabled={up || comparing}
                onClick={() => move({ type: "flip", index })}
              >
                {up ? <CardFace picture={card.picture} /> : <span className="concentration__back" aria-hidden="true">?</span>}
                {matched ? <Icon name="check" className="concentration__tick" /> : null}
              </button>
            </li>
          );
        })}
      </ul>

      <p className="concentration__message" role="status">{message}</p>

      {comparing ? (
        <button ref={turnBack} type="button" className="concentration__button kad-tap kad-focusable" onClick={settle}>
          Turn them back
        </button>
      ) : null}
      {concentrationComplete(state) ? (
        <button type="button" className="concentration__button kad-tap kad-focusable" onClick={onReplay}>
          Shuffle and play again
        </button>
      ) : null}
    </div>
  );
}
