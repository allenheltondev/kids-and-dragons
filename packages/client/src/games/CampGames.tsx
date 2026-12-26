/**
 * Games, from Camp in the adventure book (#803): a button over the camp, the
 * picker of four pictured games, and the controls every round shares (play
 * again, other games, back to camp). The camp it is given stays mounted and
 * hidden while a child is away in the games, so they come back to the same
 * hero, crew and place on the page, and editing is as it was.
 *
 * Where a child is, and what a game may be, is game-picker.ts; nothing here
 * writes anything.
 */

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { useItems } from "../store";
import { DETAIL_STEP, useBackStep } from "../store/back-steps";
import { Icon } from "../screens/icons";
import { loadFieldGuide, useEnsureContent } from "../screens/content";
import { Button } from "../ui/Button";
import { ChunkBoundary } from "../ui/ChunkBoundary";
import { Spinner } from "../ui/Spinner";
import { useOnline } from "../ui/useOnline";
import { CAMP_GAME_MODULES, type CampGame, type CampGameRoundProps } from "./camp-game";
import { campGameCatalog } from "./camp-game-catalog";
import { CAMP_GAMES, gameAvailability, gameShellReduce, initialGameShell } from "./game-picker";
import "./CampGames.css";

export interface CampGamesProps {
  journal: JournalResponse;
  heroId: string;
  crewId: string | null;
  /** The camp itself. */
  children: ReactNode;
  /** The finished games, and whether this is a production build: tests give their own. */
  games?: readonly CampGame[];
  production?: boolean;
}

export function CampGames({
  journal,
  heroId,
  crewId,
  children,
  games = CAMP_GAME_MODULES,
  production = import.meta.env.PROD,
}: CampGamesProps): ReactElement {
  const [state, dispatch] = useReducer(gameShellReduce, { heroId, crewId }, initialGameShell);
  // Another hero or crew: said while rendering, so no round is ever drawn with the wrong one's things.
  if (state.context.heroId !== heroId || state.context.crewId !== crewId) {
    dispatch({ type: "crew-changed", context: { heroId, crewId } });
  }
  const open = state.screen !== "camp";
  // In production with nothing built yet, there is nothing to open.
  const offered = !production || CAMP_GAMES.some((game) => games.some((g) => g.id === game.id));

  useBackStep(open ? () => { dispatch({ type: "back" }); return true; } : null, DETAIL_STEP);

  const root = useRef<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const entry = useRef<HTMLDivElement | null>(null);
  const campScroll = useRef(0);
  const last = useRef(state.screen);
  // Focus follows the screen, and Camp comes back scrolled where it was left.
  useLayoutEffect(() => {
    const was = last.current;
    last.current = state.screen;
    if (was === state.screen) return;
    const scroller = root.current?.parentElement;
    if (state.screen === "camp") {
      if (scroller) scroller.scrollTop = campScroll.current;
      entry.current?.querySelector("button")?.focus({ preventScroll: true });
    } else {
      if (scroller) scroller.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    }
  }, [state.screen]);

  return (
    <div ref={root} className="camp-games">
      {!open && offered ? (
        <div ref={entry} className="camp-games__entry">
          <Button
            variant="secondary"
            size="lg"
            block
            icon={<Icon name="dice" />}
            onClick={() => {
              campScroll.current = root.current?.parentElement?.scrollTop ?? 0;
              dispatch({ type: "open-picker" });
            }}
          >
            Games
          </Button>
        </div>
      ) : null}
      {open ? (
        <OpenGames
          journal={journal}
          games={games}
          production={production}
          state={state}
          dispatch={dispatch}
          heading={heading}
        />
      ) : null}
      <div hidden={open}>{children}</div>
    </div>
  );
}

/** The field guide names the household's finds; asked for only once Games is open. */
function useGuide(online: boolean): FieldGuide | "loading" | "missing" {
  const [guide, setGuide] = useState<FieldGuide | "loading" | "missing">("loading");
  useEffect(() => {
    let live = true;
    loadFieldGuide().then(
      (found) => { if (live) setGuide(found); },
      () => { if (live) setGuide("missing"); },
    );
    return () => {
      live = false;
    };
  }, [online]);
  return guide;
}

function OpenGames({
  journal,
  games,
  production,
  state,
  dispatch,
  heading,
}: {
  journal: JournalResponse;
  games: readonly CampGame[];
  production: boolean;
  state: ReturnType<typeof initialGameShell>;
  dispatch: (action: Parameters<typeof gameShellReduce>[1]) => void;
  heading: React.RefObject<HTMLHeadingElement | null>;
}): ReactElement {
  useEnsureContent();
  const items = useItems();
  const online = useOnline();
  const guide = useGuide(online);
  const { heroId, crewId } = state.context;
  const catalog = useMemo(
    () => campGameCatalog(journal, {
      ...(heroId !== null ? { heroId } : {}),
      crewId,
      fieldGuide: typeof guide === "string" ? null : guide,
      items,
    }),
    [journal, heroId, crewId, guide, items],
  );

  if (state.screen === "playing") {
    const game = games.find((g) => g.id === state.gameId);
    const title = CAMP_GAMES.find((g) => g.id === state.gameId)?.title;
    return (
      <section className="camp-games__screen" aria-labelledby="camp-games-title">
        <h2 ref={heading} id="camp-games-title" className="camp-games__title" tabIndex={-1}>{title}</h2>
        {game ? (
          <ChunkBoundary inline message="This game couldn’t open.">
            <Suspense fallback={<div className="journal__busy" role="status"><Spinner /><span>Getting the game ready…</span></div>}>
              <Round key={state.round} game={game} catalog={catalog} round={state.round} dispatch={dispatch} />
            </Suspense>
          </ChunkBoundary>
        ) : null}
        <div className="camp-games__controls">
          <Button variant="primary" icon={<Icon name="shuffle" />} onClick={() => dispatch({ type: "replay" })}>Play again</Button>
          <Button variant="secondary" icon={<Icon name="back" />} onClick={() => dispatch({ type: "back" })}>Other games</Button>
          <Button variant="ghost" icon={<Icon name="rest" />} onClick={() => dispatch({ type: "exit" })}>Back to camp</Button>
        </div>
      </section>
    );
  }

  // Content that would not come counts as not on this device, whatever the browser says about the signal.
  const missing = guide === "missing";
  const cards = gameAvailability(catalog, {
    finished: games.map((g) => g.id),
    production,
    offline: !online || missing,
    downloaded: Object.fromEntries(CAMP_GAMES.map((g) => [g.id, !missing])),
  });
  return (
    <section className="camp-games__screen" aria-labelledby="camp-games-title">
      <h2 ref={heading} id="camp-games-title" className="camp-games__title" tabIndex={-1}>Games</h2>
      {catalog.crewName ? <p className="camp-games__crew">{`${catalog.crewName}'s camp`}</p> : null}
      {guide === "loading" ? (
        <div className="journal__busy" role="status"><Spinner /><span>Getting the games ready…</span></div>
      ) : (
        <ul className="camp-games__list">
          {cards.map((card) => (
            <li key={card.id}>
              <button
                type="button"
                className={`camp-games__card kad-tap kad-focusable${card.available ? "" : " is-waiting"}`}
                aria-label={card.available ? `Play ${card.title}` : `${card.title}, not ready yet`}
                aria-describedby={`camp-game-${card.id}`}
                aria-disabled={card.available ? undefined : true}
                onClick={() => dispatch({ type: "start", availability: card })}
              >
                <img className="camp-games__art" src={card.art} alt="" />
                <span className="camp-games__name">{card.title}</span>
                <span id={`camp-game-${card.id}`} className="camp-games__words">
                  <span>{card.blurb}</span>
                  {card.available ? null : <span className="camp-games__why">{card.message}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* A tap on a game that cannot be played answers aloud. */}
      <p className="camp-games__said" role="status">{state.message}</p>
      <Button variant="ghost" block icon={<Icon name="rest" />} onClick={() => dispatch({ type: "exit" })}>Back to camp</Button>
    </section>
  );
}

/**
 * One round, mounted per round number: its delayed actions are its own, and
 * unmounting (replay, leaving, another crew) cancels whatever has not happened.
 */
function Round({
  game,
  catalog,
  round,
  dispatch,
}: {
  game: CampGame;
  catalog: CampGameRoundProps["catalog"];
  round: number;
  dispatch: (action: Parameters<typeof gameShellReduce>[1]) => void;
}): ReactElement {
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const asked = useRef(0);
  // Set once the round is gone, so a late answer (a promise, a sound ending) starts nothing.
  const over = useRef(false);
  useLayoutEffect(() => {
    over.current = false;
    const mine = timers.current;
    return () => {
      over.current = true;
      for (const timer of mine) clearTimeout(timer);
      mine.clear();
    };
  }, []);
  const later = useCallback((action: () => void, ms: number) => {
    if (over.current) return;
    const id = `${round}:${++asked.current}`;
    dispatch({ type: "pending", id });
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      dispatch({ type: "pending-done", id });
      action();
    }, ms);
    timers.current.add(timer);
  }, [round, dispatch]);
  return (
    <game.Play
      catalog={catalog}
      round={round}
      later={later}
      replay={() => dispatch({ type: "replay" })}
      exit={() => dispatch({ type: "exit" })}
    />
  );
}
