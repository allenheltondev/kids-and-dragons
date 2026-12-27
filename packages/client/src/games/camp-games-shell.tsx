/**
 * Camp Games picker and shared round controls (#803, epic #801).
 *
 * One shared way for each of the four games to declare itself: a
 * `CampGameDefinition` says its title and blurb, whether it is finished,
 * whether this hero and crew can play it right now (from the spoiler-safe
 * #802 catalog alone), and how a round of it is drawn. The shell owns the
 * picker, starting a round, replaying it and leaving it, so every game
 * behaves the same way around the edges:
 *
 *   - Unfinished games are hidden in production. In development they show
 *     as choices that say they are still being made, so the shell can land
 *     and be tried before any game does.
 *   - A game the catalog cannot feed yet stays visible with a kid-friendly
 *     reason that names nothing undiscovered; it cannot be started.
 *   - Starting, replaying and leaving remount the round (a fresh `key`), so
 *     pending round actions — a timer turning cards back over, say — are
 *     cleaned up by the game's own effect cleanup and never outlive the
 *     round. Changing hero or crew remounts the camp pane around this, for
 *     the same reason.
 *   - Leaving returns to the picker in the same book context. Nothing here
 *     writes: play never edits the real camp or queues a gameplay write,
 *     and normal camp editing stays available outside a round.
 *   - The picker opens on a tap ("Games"), and only then does the caller
 *     load the field-guide content that names the household's finds: a
 *     quiet camp visit fetches nothing.
 */

import { useState } from "react";
import type { ReactElement } from "react";
import { DETAIL_STEP, useBackStep } from "../store/back-steps";
import type { CampGameCatalog } from "./camp-game-catalog";
import { ConcentrationGame } from "./ConcentrationGame";
import "./camp-games-shell.css";

/** Whether a game can be played with this catalog, and if not, why not — in kid-friendly words naming nothing undiscovered. */
export type CampGameAvailability =
  | { available: true }
  | { available: false; reason: string };

/** What the shell hands a game for one round. `round` changes on every start and replay. */
export interface CampGameRoundProps {
  catalog: CampGameCatalog;
  round: number;
  onReplay: () => void;
  onExit: () => void;
  /** A game's own choice (a mode), kept across replays while the shell is up. */
  choice?: string;
  onChoice: (choice: string) => void;
}

/** A game's declaration to the shell: availability, start, replay and exit are the shell's; the round itself is the game's. */
export interface CampGameDefinition {
  id: string;
  title: string;
  blurb: string;
  /** Finished games show in production; unfinished ones are hidden there. */
  finished: boolean;
  availability: (catalog: CampGameCatalog) => CampGameAvailability;
  render: (props: CampGameRoundProps) => ReactElement;
}

const NEED_MORE_PICTURES: CampGameAvailability = {
  available: false,
  reason: "Find a few more pictures on your adventures, then come back and play.",
};
const STILL_BEING_MADE: CampGameAvailability = {
  available: false,
  reason: "This game is still being made.",
};

/** A round that is not a game yet: what an unfinished declaration draws outside production. */
function stillBeingMade(title: string): ReactElement {
  return (
    <div className="camp-games__making">
      <p>{`${title} is still being made. Come back soon!`}</p>
    </div>
  );
}

function picturesAtLeast(count: number): (catalog: CampGameCatalog) => CampGameAvailability {
  return (catalog) => (catalog.pictures.length >= count ? { available: true } : NEED_MORE_PICTURES);
}

/**
 * The four Camp Games, declared before any of them is finished so the
 * picker can land first (#803). Each game issue replaces its entry's
 * `render` with the real round and flips `finished` to true; until then
 * the entry is hidden in production. Creature Concentration (#812) is
 * finished and registered; the other three are still being made.
 */
export const CAMP_GAMES: readonly CampGameDefinition[] = [
  {
    id: "hide-and-seek",
    title: "Hide and Seek",
    blurb: "Find your buddy hiding in a familiar place.",
    finished: false,
    availability: (catalog) =>
      catalog.buddy && catalog.settings.length > 0
        ? { available: true }
        : { available: false, reason: "Your buddy needs a familiar place to hide. Visit somewhere new, then come back and play." },
    render: () => stillBeingMade("Hide and Seek"),
  },
  {
    id: "who-am-i",
    title: "Who Am I?",
    blurb: "Guess the creature from its clues.",
    finished: false,
    availability: (catalog) =>
      catalog.creatures.length >= 4 ? { available: true } : NEED_MORE_PICTURES,
    render: () => stillBeingMade("Who Am I?"),
  },
  {
    id: "whats-missing",
    title: "What's Missing?",
    blurb: "Spot what vanished from camp.",
    finished: false,
    availability: (catalog) =>
      catalog.campPieces.length >= 3 ? { available: true } : NEED_MORE_PICTURES,
    render: () => stillBeingMade("What's Missing?"),
  },
  {
    id: "concentration",
    title: "Creature Concentration",
    blurb: "Turn over cards and match the pictures.",
    finished: true,
    availability: picturesAtLeast(3),
    render: ({ catalog, onExit, choice, onChoice }) => (
      <ConcentrationGame
        catalog={catalog}
        onExit={onExit}
        initialMode={choice === "habitat" ? "habitat" : "classic"}
        onModeChange={onChoice}
      />
    ),
  },
];

/** The games a child may see: unfinished ones are hidden in production. */
export function visibleCampGames(
  games: readonly CampGameDefinition[],
  production: boolean,
): CampGameDefinition[] {
  return games.filter((game) => game.finished || !production);
}

export function CampGames({
  catalog,
  games = CAMP_GAMES,
  production = false,
  downloadsMissing = false,
  onOpen,
}: {
  catalog: CampGameCatalog;
  games?: readonly CampGameDefinition[];
  /** Production hides unfinished games; development shows them as still being made. */
  production?: boolean;
  /** The field-guide content could not be read: explain missing downloads in kid-friendly words. */
  downloadsMissing?: boolean;
  /** Called when the child opens Games: the caller loads the content that names the finds. */
  onOpen?: () => void;
}): ReactElement | null {
  const visible = visibleCampGames(games, production);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const open = visible.find((game) => game.id === openId) ?? null;

  const exit = (): void => setOpenId(null);
  // The book's back button leaves the round, then the picker, before it leaves the page.
  useBackStep(
    open ? () => { exit(); return true; }
      : pickerOpen ? () => { setPickerOpen(false); return true; }
        : null,
    DETAIL_STEP,
  );

  if (visible.length === 0) return null;

  if (!pickerOpen && !open) {
    return (
      <section className="camp-games" aria-label="Games" data-testid="camp-games-closed">
        <button
          type="button"
          className="camp-games__button kad-tap kad-focusable"
          aria-label="Open games"
          onClick={() => { setPickerOpen(true); onOpen?.(); }}
        >
          Games
        </button>
      </section>
    );
  }

  if (open) {
    const replay = (): void => setRound((n) => n + 1);
    return (
      <section className="camp-games" aria-label={open.title} data-testid="camp-games-round">
        <header className="camp-games__round-head">
          <h3 className="camp-games__title">{open.title}</h3>
          <div className="camp-games__controls">
            <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={replay}>
              Play again
            </button>
            <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={exit}>
              Back to camp
            </button>
          </div>
        </header>
        {/* A fresh key per round: starting, replaying and leaving all clean
            up the old round's pending actions by unmounting it. */}
        <div key={`${open.id}:${round}`}>
          {open.render({
            catalog,
            round,
            onReplay: replay,
            onExit: exit,
            choice: choices[open.id],
            onChoice: (choice) => setChoices((now) => ({ ...now, [open.id]: choice })),
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-labelledby="camp-games-heading" data-testid="camp-games">
      <h3 className="camp-games__title" id="camp-games-heading">Games</h3>
      {downloadsMissing ? (
        <p className="camp-games__note" role="status">
          Some pictures are still on their way. Open your book once while your phone has a signal, and they will come along for next time.
        </p>
      ) : null}
      <ul className="camp-games__choices">
        {visible.map((game, index) => {
          const availability = game.finished ? game.availability(catalog) : STILL_BEING_MADE;
          // Illustrated from pictures the household already knows (#802):
          // a discovered picture, never an undiscovered one.
          const art = catalog.pictures[index % Math.max(1, catalog.pictures.length)]?.art ?? null;
          return (
            <li key={game.id} className="camp-games__choice">
              <button
                type="button"
                className="camp-games__pick kad-focusable"
                disabled={!availability.available}
                aria-label={availability.available ? `Play ${game.title}` : `${game.title}: ${availability.reason}`}
                onClick={() => { setRound((n) => n + 1); setOpenId(game.id); }}
              >
                {art ? <img className="camp-games__art" src={art} alt="" aria-hidden="true" /> : null}
                <span className="camp-games__pick-title">{game.title}</span>
                <span className="camp-games__pick-blurb">{game.blurb}</span>
              </button>
              {!availability.available ? (
                <p className="camp-games__reason">{availability.reason}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
