/**
 * "Games", from Camp in the adventure book (#803, epic #801).
 *
 * The shell every Camp Game shares: the picker of four painted choices, one
 * round at a time, and Play again, All games and Back to camp around it. The
 * rules of moving between them are `gameShellReduce` (games/game-picker.ts);
 * what a game must provide is games/camp-game-modules.ts.
 *
 * Read-only: the rounds are dealt from the saved book (games/camp-game-catalog.ts),
 * and nothing here edits the camp or sends anything to a table. The camp and its
 * editing stay as they were underneath (CampPane), for when she comes back.
 * Lazy: CampPane loads this chunk the first time "Games" is opened.
 */

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { campGameCatalog, type CampGameCatalog } from "../games/camp-game-catalog";
import { CAMP_GAME_MODULES, type CampGameModule, type CampGameModules, type CampGameRoundProps } from "../games/camp-game-modules";
import { CAMP_GAMES, gameAvailability, gameShellReduce, initialGameShell, type CampGameId, type GameContext } from "../games/game-picker";
import { DETAIL_STEP, useBackStep } from "../store/back-steps";
import { useItems } from "../store";
import { ChunkBoundary } from "../ui/ChunkBoundary";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { useOnline } from "../ui/useOnline";
import { loadFieldGuide, useEnsureContent } from "./content";
import { Icon } from "./icons";
import "./CampGames.css";

export interface CampGamesProps {
  journal: JournalResponse;
  context: GameContext;
  crews: readonly JournalCrewCamp[];
  onCrew: (id: string | null) => void;
  /** Back to Camp. */
  onClose: () => void;
  /** Test seams: the built games, and whether this is a production build. */
  games?: CampGameModules;
  production?: boolean;
}

export default function CampGames({
  journal,
  context,
  crews,
  onCrew,
  onClose,
  games = CAMP_GAME_MODULES,
  production = import.meta.env.PROD,
}: CampGamesProps): ReactElement {
  const [state, dispatch] = useReducer(gameShellReduce, context, (first) =>
    gameShellReduce(initialGameShell(first), { type: "open-picker" }),
  );
  const { heroId, crewId } = context;
  useLayoutEffect(() => {
    dispatch({ type: "crew-changed", context: { heroId, crewId } });
  }, [heroId, crewId]);
  useEffect(() => {
    if (state.screen === "camp") onClose();
  }, [state.screen, onClose]);
  // The book's Back button walks a round → the games → Camp before it leaves the tab.
  useBackStep(state.screen === "camp" ? null : () => (dispatch({ type: "back" }), true), DETAIL_STEP);

  // The book's content that names what she has found (saved with the app, so it opens offline).
  useEnsureContent();
  const items = useItems();
  const online = useOnline();
  const [guide, setGuide] = useState<FieldGuide | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadFieldGuide().then(
      (found) => { if (live) setGuide(found); },
      () => { if (live) setGuide(null); },
    );
    return () => {
      live = false;
    };
  }, [online]);

  const catalog = useMemo(
    () => campGameCatalog(journal, { heroId: heroId ?? undefined, crewId, fieldGuide: guide ?? null, items }),
    [journal, heroId, crewId, guide, items],
  );
  const unsaved = useUnsavedGames(games, catalog, online);
  const finished = Object.keys(games);
  // With the guide unread, a game short of things may only be short of the download.
  const short =
    guide === null
      ? gameAvailability(catalog, { finished }).filter((g) => g.reason === "needs-discoveries").map((g) => g.id)
      : [];
  const choices = gameAvailability(catalog, {
    finished,
    production,
    offline: !online || guide === null,
    downloaded: Object.fromEntries([...unsaved, ...short].map((id) => [id, false])),
  });

  // A new screen is read from its heading, not from wherever the last button was.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [state.screen]);

  // A change of hero or crew is not dealt for a moment with the old round still up.
  const game = state.screen === "playing" && state.context.heroId === heroId && state.context.crewId === crewId
    ? CAMP_GAMES.find((c) => c.id === state.gameId)
    : undefined;
  const round = game ? games[game.id] : undefined;
  const replay = useCallback(() => dispatch({ type: "replay" }), []);
  const exit = useCallback(() => dispatch({ type: "exit" }), []);
  const onPending = useCallback((id: string) => dispatch({ type: "pending", id }), []);
  const onDone = useCallback((id: string) => dispatch({ type: "pending-done", id }), []);

  return (
    <div className="kad-surface kad-surface--player" data-surface="player">
      <div className="camp-games kad-scroll" data-testid="camp-games">
        <div className="camp-games__body">
          <h2 className="camp-games__title" ref={heading} tabIndex={-1}>
            {game ? game.title : "Camp games"}
          </h2>

          {game && round ? (
            <>
              <div className="camp-games__controls">
                <Button variant="secondary" icon={<Icon name="back" />} onClick={() => dispatch({ type: "back" })}>All games</Button>
                <Button variant="secondary" icon={<Icon name="forward" />} onClick={replay}>Play again</Button>
                <Button variant="secondary" icon={<Icon name="rest" />} onClick={exit}>Back to camp</Button>
              </div>
              <ChunkBoundary key={`${game.id}:${state.round}`} inline message="The game couldn’t open.">
                <Suspense fallback={<div className="camp-games__busy" role="status"><Spinner /><span>Setting up…</span></div>}>
                  <RoundHost
                    module={round}
                    catalog={catalog}
                    context={state.context}
                    round={state.round}
                    replay={replay}
                    exit={exit}
                    onPending={onPending}
                    onDone={onDone}
                  />
                </Suspense>
              </ChunkBoundary>
            </>
          ) : (
            <>
              <div className="camp-games__controls">
                <Button variant="secondary" icon={<Icon name="back" />} onClick={exit}>Back to camp</Button>
              </div>
              {crews.length > 1 ? (
                <div className="book-camp__crews" role="radiogroup" aria-label="Which crew is playing">
                  {crews.map((c) => (
                    <button
                      key={c.crew ?? ""}
                      type="button"
                      role="radio"
                      aria-checked={c.crew === crewId}
                      className={`book-camp__crew kad-tap kad-focusable${c.crew === crewId ? " is-on" : ""}`}
                      onClick={() => onCrew(c.crew)}
                    >
                      <Icon name="crew" />
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              <p className="camp-games__said" role="status" data-testid="camp-games-said">{state.message ?? ""}</p>
              {guide === undefined ? (
                <div className="camp-games__busy" role="status"><Spinner /><span>Getting the games ready…</span></div>
              ) : (
                <ul className="camp-games__list">
                  {choices.map((choice) => (
                    <li key={choice.id}>
                      <button
                        type="button"
                        className={`camp-games__card kad-tap kad-focusable${choice.available ? "" : " is-waiting"}`}
                        aria-label={choice.available ? `Play ${choice.title}` : `${choice.title}, not ready yet`}
                        aria-describedby={`camp-game-${choice.id}`}
                        onClick={() => dispatch({ type: "start", availability: choice })}
                      >
                        <img className="camp-games__art" src={choice.art} alt="" draggable={false} />
                        <span className="camp-games__name">{choice.title}</span>
                        <span className="camp-games__words" id={`camp-game-${choice.id}`}>
                          <span>{choice.blurb}</span>
                          {choice.available ? null : <span className="camp-games__why">{choice.message}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const ALL_SAVED: readonly CampGameId[] = [];

/** With no signal, the built games that say their things are not saved on this phone. */
function useUnsavedGames(games: CampGameModules, catalog: CampGameCatalog, online: boolean): readonly CampGameId[] {
  const [unsaved, setUnsaved] = useState(ALL_SAVED);
  useEffect(() => {
    if (online) {
      setUnsaved(ALL_SAVED);
      return;
    }
    let live = true;
    const asked = (Object.entries(games) as [CampGameId, CampGameModule][]).map(async ([id, game]) => {
      const saved = game.downloaded ? await game.downloaded(catalog).catch(() => false) : true;
      return saved ? null : id;
    });
    void Promise.all(asked).then((ids) => {
      if (live) setUnsaved(ids.filter((id): id is CampGameId => id !== null));
    });
    return () => {
      live = false;
    };
  }, [games, catalog, online]);
  return unsaved;
}

/**
 * One round. It is mounted per round, and its delayed actions die with it: a
 * replay, Back, exit, another crew or leaving the tab all unmount it.
 */
function RoundHost({
  module,
  onPending,
  onDone,
  ...props
}: Omit<CampGameRoundProps, "later"> & {
  module: CampGameModule;
  onPending: (id: string) => void;
  onDone: (id: string) => void;
}): ReactElement {
  const ended = useRef(false);
  const count = useRef(0);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const cancel = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    timers.current.delete(id);
    onDone(id);
  }, [onDone]);
  const later = useCallback<CampGameRoundProps["later"]>((action, ms) => {
    // Asked after the round ended (a slow load, say): nothing to schedule.
    if (ended.current) return () => undefined;
    const id = `${props.round}:${++count.current}`;
    onPending(id);
    timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      onDone(id);
      action();
    }, ms));
    return () => cancel(id);
  }, [props.round, onPending, onDone, cancel]);
  // A layout effect, so it has reopened before any effect of the game's own schedules something.
  useLayoutEffect(() => {
    ended.current = false;
    const waiting = timers.current;
    return () => {
      ended.current = true;
      for (const id of [...waiting.keys()]) cancel(id);
    };
  }, [cancel]);
  const { Round } = module;
  return <Round {...props} later={later} />;
}
