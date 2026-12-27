# `content/` — the game as data

## Story interactions

An `interaction` scene combines a reusable mechanic with your story, art, cast,
and outcome branches. The engine handles readiness, participation, results,
retry, assistance, and continuation. No scene-specific client code is needed.

```json
{
  "type": "interaction",
  "narration": "Tansy hangs a little bell from the gate.",
  "cast": [{ "figure": "entities/faun", "name": "Tansy" }],
  "interaction": {
    "kind": "precision",
    "cue": "Tap when the seed reaches the gold.",
    "actionLabel": "Toss the seed!",
    "target": 0.5,
    "width": 0.3,
    "periodMs": 4000
  },
  "onSuccess": { "goto": "next_scene", "narration": "Ding!" },
  "onFailure": { "goto": "next_scene", "narration": "Tansy catches the seed and rings the bell for you." },
  "onAssisted": { "goto": "next_scene", "narration": "Together you guide the seed into the bell." }
}
```

All three kinds require `cue` and `actionLabel`:

| Kind | Additional fields | Reusable behavior |
| --- | --- | --- |
| `precision` | `target` (0–1), `width` (0.05–1), `periodMs` (2000–20000) | Repeating aim marker; relaxed play doubles target width. |
| `cooperate` | `supportLabel` | Everyone holds together for a short shared lift. Releasing resets progress. Solo and relaxed play use props, and the action finishes automatically. |
| `sequence` | `options` with unique `id`, `label`, `icon`; `answer` as an ordered list of option ids; `clues` as shareable strings | Players share clues and assemble a sequence. Repeated option ids in an answer are allowed. |
| `tracking` | `covers` (2–4 position labels); `start` (zero-based position), `swaps` (pairs of different position indexes), `stepMs` (800–5000) | Reveal a glow, move the covers, then choose its final position. Relaxed play reveals the final location. |
| `memory` | `options`, `answer`, `stepMs` (600–5000) | Watch a symbol pattern and echo it. Repeats are allowed. Relaxed play keeps a reference visible. |
| `timing` | Same fields as `precision` | A repeating wait/now signal for sneaking, jumping, or dodging. No deadline. |
| `balance` | `objectLabel` | Every connected hero contributes lift in quarter steps. Different contributions can balance the shared load; it finishes automatically when everyone is lifting and the shared marker reaches the gold. Relaxed play widens the target. |
| `relay` | `objectLabel` | Each connected hero catches and passes the object in turn. Disconnected receivers are skipped; solo play catches and sends to the destination. |
| `play` | `options` with `id`, `label`, `icon`, and `reaction`; `participation` (`any` or `everyone`); optional `stages` | Freely feed, pet, celebrate, or contribute to a shared scene. Optional stages advance on each tap, useful for waking a creature. |

For `play`, every option immediately adds its authored reaction to the shared
view. `everyone` also shows a contribution from each connected hero, useful for
camp building and celebrations. There is no scoring or miss. Completion waits
for the required participation and, when present, every stage. Repeated taps
can replay reactions; a retry clears contributions and stages. Only the latest
twelve reactions are persisted. Creature reactions and celebration descriptions
are text feedback today; they do not trigger new character animations or painted
props. Scenes can still use the existing cast and art system.

More examples are available at the Practice Meadow picnic through **Try more
meadow games**. Each optional game returns to Tansy’s closing scene so the
practice stays short; the entire catalog is not required in one sitting.

Scene-specific interaction paintings live in chapter presentation data, keyed
by real interaction scene ids. A minimal example is:

```json
"presentation": {
  "interactions": {
    "interaction_roots": { "props": ["rope-loop"] },
    "tracking_scene": {
      "props": [],
      "coverIcons": ["snow-mound", "wind-bells", "relay-sack"]
    }
  }
}
```

`props` and `coverIcons` accept ids from `storyProps.ids` in
`assets/manifest.json`; tracking art must have one `coverIcons` id for each
cover. An optional tracking `props[0]` paints the target during the initial
peek and the relaxed-mode hint only; it stays hidden throughout shuffling.
Distinct moving cover paintings use positional labels in the display, hints,
and answer buttons: answers refer to slots, not to the paintings' identities.
The validator checks scene keys, IDs, counts, and image files. These
paintings join the chapter's existing warming list automatically, so authors
do not need to duplicate them in `warmUrls`. The `fights` and `warmUrls`
presentation fields can be omitted when unused. Without a presentation entry,
the existing text and plain widget remain. If an image fails at runtime, the
interaction keeps a visible neutral cover and its labels. Tracking art stays
decorative and never exposes the hidden answer while the covers move. All
artwork is `aria-hidden`; labels and status words carry the interaction's
meaning. The Practice Meadow branch scene `first-steps-01` shows the `props`
mapping on a cooperative branch moment.

A taggable game (`precision`, `timing`, `tracking`, `memory`, `balance` or
`relay`) may carry `tags`, the same check tags a check scene uses (`force`,
`sneak`, `climb`, `charm`, `swim`, `search`). The acting hero's matchup edge on
a tag makes the game one step easier (a knack) or harder (a snag), shown under
the cue (docs/matchups.md, "Mini-games"). Tag only what honestly describes the
doing: hauling is `force`, slipping past a sentry is `sneak`, finding a hidden
thing is `search`. Copying a pattern isn't searching, and a delicate carry
isn't force. Leave a scene untagged when nothing fits. `play`, `sequence` and
`cooperate` games take no tags. An edge never changes a branch or a reward, and
relaxed play, Helping hand and retry stay for everyone.

```json
{ "type": "interaction", "tags": ["force"], "interaction": { "kind": "balance", "cue": "Lift together.", "actionLabel": "Lift", "objectLabel": "beam" }, "...": "..." }
```

Both `onSuccess` and `onFailure` must continue the story. `onAssisted` is optional,
defaulting to `onSuccess`. Every branch supports normal narration, variants, and
effects. Results wait for a phone's **See what happens next** before applying
branch effects. Retry starts a fresh attempt without reapplying `onEnter` effects.

The acting hero rotates with story turns; a connected friend takes over when
that phone is away. Clues redistribute among connected original participants,
and every phone can share all clues. Keep clues cooperative, readable aloud,
and sufficient to solve the puzzle. Never gate a required clue on a class.

Use `art`, `music`, `cast`, `discovers`, `priority`, `hint`, and narration variants
as on story scenes. Current interaction labels and clues are literal authored
strings; narration still supports normal tokens and variants. Examples are in
`first-steps-01.json`, scenes `interaction_bell`, `interaction_roots`, and
`interaction_stones`. See [runtime details and limits](../docs/briefs/story-interactions.md).

## Content files

When replacing a shipped activity with story, conversation or revised controls, a chapter may keep
the original `interaction` scene in `resumeInteractions`, keyed by its existing
scene ID. Revised controls must have a different authored interaction spec (including its cue).
Fresh entry always uses `scenes`; the archive resolves a persisted prompt whose saved spec
matches the original, or whose current scene is no longer an interaction. Preserve the original controls,
branches and effects, and keep every continuation valid. Test serialized saves,
real controls, retry, failure and assistance before removing an activity.

Rules, items, campaigns, and chapters are JSON, not code. Adding content never requires a deploy of
game code (roadmap, "Content as data"). Everything here is validated in CI by
`npm run content:validate`, because **a malformed chapter must fail the build, never the play
session** ([architecture §5](../docs/architecture.md#5-chapter-schema)).

```
content/
  rules.json                     species, classes, stats, levels, tiers   → RulesContent
  abilities.json                 what abilities do on the board           → AbilityCatalog
  items.json                     the item catalog, keyed by itemId        → ItemCatalog   (generated)
  bestiary.json                  canon's creatures, ready for a board     → Bestiary       (generated)
  world.json                     where every place is on the realm map    → WorldMap       (generated)
  help.json                      the words behind every "?" and long-press → HelpContent   (#256)
  camp.json                      the camp's pieces, shops, kit and friends → CampCatalog   (#618)
  campaigns/<id>.json            a story arc, listing its chapters        → Campaign
  chapters/<id>.json             one ~30-minute sitting                   → Chapter
  maps/<id>.json                 encounter boards — rows + spawn points   → EncounterMap
  trivia/<group>.json            the Field Guide quiz's questions, one file per group
                                 (creatures, biomes, classes, landmarks, others) → TriviaBankFile
  trivia/ladder.json             what right answers earn: badges and titles → TriviaLadder
schemas/
  rules|abilities|items|chapter|campaign|map|help|camp.schema.json  JSON Schema, draft 2020-12
  trivia|trivia-ladder.schema.json                                   the quiz (docs/trivia.md)
```

**The quiz** (`content/trivia/`, [docs/trivia.md](../docs/trivia.md)) asks only about Field Guide
pages a household has found. A question names its `entry`, lists in `also` every other page its
ask or options name (the spoiler rule `content:validate` checks), has 5 or 6 wrong options, and a
`link` (`entry`, or `shelf` when the answer is the page's own name). `npm run trivia:draft --
<entry id>` proposes candidates from a page to edit, never to ship as they are. The validator's
title match is whole words, so a plural ("yetis", "the stone trolls") is not caught: list those
pages in `also` by hand.

## Authoring XP

Three campaigns take a character from creation to Mythic, one tier each ([spec §8.1](../docs/spec.md#81-leveling)).
Because campaigns run 4–8 chapters, the number to author against is the **campaign total**, not the
per-chapter award — a four-chapter campaign simply uses larger ones.

| Campaign | Levels | Total XP across its chapters | Roughly, per chapter |
|---|---|---|---|
| 1st | 1 → 4 (**Sworn**) | ~700 | 100 for the first, ~150 after |
| 2nd | 4 → 7 (**Radiant**) | ~1900 | ~300 |
| 3rd | 7 → 10 (**Mythic**) | ~3700 | ~600 |

Two rules that keep the pacing a promise rather than an average:

- A **setback** ending pays half, and **bonus objectives** are capped at 25% of `xpAward`. Together
  those hold a campaign within about 25% of its intended total, which moves a tier by at most one
  chapter.
- Aim the tier to land **one chapter before the campaign's finale**, so the climax is played as the
  new thing rather than rewarded with it.

The first chapter of the first campaign is special: award 100, so level 2 arrives at the end of the
very first sitting.

The TypeScript types in `packages/shared/src/types/` are the contract. The schemas are kept in
lockstep with them; **where the two disagree, the TS types win** and the schema is the thing that
needs fixing.

## Gemfall is the campaign; Bramblewood is the fixture

`campaigns/gemfall.json` is the authored main arc — eight beats, sixteen files, routed by road
and by pursuit — and it is what the lobby launches. Its wiring is
[docs/campaigns/gemfall-authoring.md](../docs/campaigns/gemfall-authoring.md). Two things it uses
that the reference chapter below does not:

- **Flags that outlive a chapter.** Only members of a campaign's `routeSets` cross the chapter
  boundary, so every fork a later chapter reads — the road, the pursuit, what the party did with
  the Harvest Stone — is declared there, even the ones that select no chapter. `content:validate`
  lets a chapter gate on those without setting them itself, and refuses any path that sets two
  members of one set (the engine would quietly keep neither).
- **Text and choices that depend on the party.** `when` on a choice, `variants` on a scene or
  branch, and the `{facets}` / `{party}` tokens. `content:validate` fails a bad flag, item,
  range, token, or overlapping `replace`. The patterns (absence, scaling, callbacks with a
  fallback, party size) are in
  [gemfall-authoring.md §5](../docs/campaigns/gemfall-authoring.md#5-writing-for-the-party-you-have).
- **Costs that cost.** A party purse (`grantCoins` / `spendCoins`, gated by `when.coins`) and
  `takeItem` for the cake that was shared or the supper thrown to the wolves. A choice that
  spends or takes without a matching gate fails `content:validate`. See
  [gemfall-authoring.md §3](../docs/campaigns/gemfall-authoring.md#coins-and-food-are-real).
- **Facets as quest items.** Quest items outlive the chapter that grants them, which is what makes
  a collection collectable.

## Ordered campaigns and graph campaigns

Gemfall is an **ordered** campaign: its next chapter is chosen by chapter `index` (and, at a routed
beat, by flag), and it stays that way. A campaign that declares a `graph` — named places, the ways
between them, revisits, several endings — is a **graph** campaign instead, and its next chapter is
chosen by edge. That contract is
[docs/campaigns/graph-campaigns.md](../docs/campaigns/graph-campaigns.md). None ships yet; the
illustrative ones are test fixtures outside `content/`. A campaign's mode is part of its identity, so
turning an existing campaign into a graph is a new campaign id, never an edit.

**Writing one?** Start with the
[graph campaign authoring guide](../docs/campaigns/graph-campaigns-authoring.md): step by step from
an empty file to a green build, with the Continental Rift vertical slice (#203) as the worked example
and the checklist a graph campaign has to pass before review.

Tooling for a campaign graph (all read-only; the ordered campaigns are skipped, not inspected):

- `npm run content:validate` — parses the declaration and lints it (unreachable places, dead ends,
  softlocks, rifts that strand a party).
- **Graph proofs.** The route search takes seconds (Riftlight walks over two hundred thousand
  states), so each clean walk is recorded in `content/graph-proofs/<campaign>.json`, and the
  server trusts a proof that matches the content it loads instead of walking at every start
  (`packages/shared/src/graph-proof.ts`). Changing a graph campaign's `graph`, `routeSets` or
  any flag its chapters set makes the proof stale. Prose edits do not. The proofs are a cache:
  the folder is ignored by git and there is nothing to commit. `content:validate` records a
  walk as it makes it, and the test run, the build, `npm run setup` and `npm run dev` refresh a
  stale proof themselves (`tools/content/graph-proofs.ts`). `npm run content:proofs` does only
  that, by hand.
- `npm run content:journey -- --campaign <file-or-id>` — an outline of the places, doors and
  endings; `--format mermaid|dot|json` for a diagram or script-ready data; route coverage (what is
  reachable, the shortest way to each ending, what a used-up door leaves behind, where a party can
  get stuck); `--playtest` / `--walk` / `--path` to drive the real runtime and check its invariants;
  `--save file.json` to check a stored journey. See
  [Inspection and playtest tooling (#202)](../docs/campaigns/graph-campaigns.md#inspection-and-playtest-tooling-202).
- `npm run content:graph` is a *chapter*-level tool and is unchanged by any of this.
- `npm run content:continuity` sweeps every campaign file, a graph campaign by its places and ways
  (what every way into a place guarantees, and what each way's gate proves); see
  [Continuity in a graph campaign](../docs/campaigns/graph-campaigns-authoring.md#continuity-introduce-before-you-use).

## Environmental encounters (#201)

An encounter scene may carry an `environment`: a visible rift clock, hazard tiles, timed exits, a
captive to free and monsters the rift moves — plus `onEscape` / `onTimeout` branches for the
endings those make possible. Only the practice uses it (an exit to walk to and a captive to help out of the mud; see "The practice" below), and a scene without it fights
exactly as before. Everything happens where a figure **stops** (turn ends) or as a round starts,
never mid-move. `npm run content:validate` checks the tiles against the scene's map (open ground,
off the party's spawns, reachable) and that exactly the right extra branches are present. The
contract, with a worked sandbox chapter, is
[Environmental combat (#201)](../docs/campaigns/graph-campaigns.md#environmental-combat-201).

Guidance:

- Say the rule in the labels: "The rift closes", "Rift fire", "The tear in the air" — the phone
  builds "The rift closes in 2 rounds" and "stopping on it costs 2 hearts" from them.
- Make every way out a real choice with a price: an exit that opens late, a captive away from it,
  fire on the short path. Write the consequence into the branch (`setFlag`, variants) or the
  rescue's `effects`; a graph campaign turns those flags into world facts with `onComplete`.

## The practice

`campaigns/first-steps.json` and `chapters/first-steps-01.json` are the practice (#255): one short
chapter, offered in the lobby while any seated hero is new, that teaches by doing. The server never
plays it as a campaign (no attempt, no claim, no XP, nothing carried) and marks every seated hero
`practiced` when it ends; that wiring is
[architecture §4.5, "The practice"](../docs/architecture.md#the-practice-255). The content rules,
held by `tools/content/first-steps.test.mjs`:

- **It teaches in order, by doing:** pick a choice, roll a check, take a story turn, move on the
  board, use a card, help a knocked-down friend, rest. Each step is a scene where the party does
  the thing, and that scene carries one `hint`, on every path.
- **A `hint`** is one or two sentences of what to tap, in the game's voice: "This is the board. On
  your turn, tap a gold square to walk there." The shared screen shows it under the narration and
  reads it after it; the phone shows it with a button that reads it again. It is never narration,
  so the recap never sees it. Only the practice has hints: a real chapter trusts
  the table to know the game.
- **Nothing costs anything.** `xpAward` is 0, no objectives or props, and no `damage`, item,
  coin or XP effects. Every failed roll and every lost fight goes on to the same next step, and
  every fight branch heals the party, because HP outlives a scene and a hero knocked down in one
  fight would otherwise start the next one down. The captive has no deadline and nothing can drag
  her away.
- **Help Up is played, not described.** The Bun fight carries `friendDown: true`: with two or more
  heroes seated, the one after the story-turn holder starts that fight knocked down, and the others
  stand beside them and play the real Help Up card. At a table of one there is nobody to help, so
  nobody goes down; Bun (a captive with no deadline) is the lesson there, and is in the fight for
  everybody. Only the practice may use `friendDown`.
- **It is short.** About 15 minutes, so a mixed party is not slowed down much: the 30-scene bar in
  [gemfall-authoring.md §4](../docs/campaigns/gemfall-authoring.md#4-shape-of-a-chapter) is for a
  real evening's chapter, not this. Its fights are the only ones in a shipped chapter with an
  `environment` (an exit to walk to, Bun to help out of the mud), because those are the lessons.

## Help (#256)

`help.json` is what a kid reads, and hears, when they tap "?" on a screen or press and hold a card, a
buff or an item, and the one line on the shared screen that says how to join. It is content so a fix
is an edit here and not a code change. Write it for a child of eight listening to an adult read it
off the TV:

- **One or two short sentences** per entry (at most 28 words), US spelling, no em dashes.
  `npm run content:validate` checks the sentence count, the dashes and the length.
- **`surfaces`** has one entry for every place a player can be looking: story, combat, sheet,
  inventory, map, guide, world, creation. A new surface is a new id in `HELP_SURFACE_IDS`
  (`packages/shared/src/help.ts`) and a new entry here; `help-coverage.test.tsx` fails until both
  exist, and fails again if a screen declares a `data-surface` it does not know.
- **`things`** says what a card, a buff and an item are. A held thing shows its own words first (an
  item's `text`, a card's summary) and these only when it has none.
- **`join`** is the line under the room code and QR. It must be true of a four-letter family room and
  a six-letter visitor room, so it never says how many letters.
- `icon` is an icon id from the shared icon set; a test checks that it exists.

## Priority scenes

Some scenes carry the story and most do not. A non-combat scene (`story`, `check`, `choice_point`,
`rest`) may say so with `priority`:

| | Means | Example | On the shared screen |
|---|---|---|---|
| `1` | A **revelation** — the campaign turns on what the party learns here. | Gemfall's `scene_whole_truth`: the gemstones are a seal, and the seal holds a titan under Mount Red Sky. | A gold **Remember this!** ribbon, a gilded plate, gold words that land slowly. |
| `2` | A **clue** — worth noticing, but the story survives a party that skims it. | Bramblewood's `scene_stone_words`. | A quieter **A clue** ribbon. |

Leave it off everywhere else, which is nearly everywhere: a p1 that turns up every few scenes
stops meaning anything. As a rule of thumb, a chapter has at most one p1 on any path through it.

What it does beyond the look:

- **The ribbon is said aloud** ahead of the narration, so a listener gets it too.
- **The end-of-chapter recap retells every p1 the party walked through**, once each and in its
  own words (variants and `{tokens}` resolved), so the table hears the revelation again before
  they go to bed.

Put the fact in the narration itself, in plain words. The ribbon tells the room to pay attention;
it cannot tell them what to pay attention to.

## Who owns a beat

Every moment the story hands one hero goes to the beat's **owner**: a Story choice with more than
one way on, an ordinary check's die (`roller` absent or `"party"`), the lead of a game. The owner
is the story-turn holder, and the shared screen puts their face and name on the plate ("Pip's turn
to choose", "Pip's roll"), so a stretch of the chapter is centred on one kid instead of the die
hopping round the table scene by scene.

The owner keeps the spotlight for three moments (`SPOTLIGHT_BEAT`), then it passes to the next
seat. It also passes early, once the owner has had a moment:

- at a Rest, where a beat naturally breaks;
- at a scene with `"spotlight": "next"`, where you start a new beat: the party reaches a new place,
  or a new person takes the stage. Put it on the scene that opens the beat.

A vote is the whole party's and is nobody's moment (the owner breaks its ties). A `best`, `active`
or `all` check is nobody's moment either. Write the beat for its owner: one person's problem, a
choice and a roll that follow from each other. The words never name them (a recorded voice cannot
say a player's name), and the screen does.

## The chapter's goal

Every chapter says what the party is trying to do, and the table can see it the whole time
(#356). `goal` is one sentence in kid words and two to four steps, its milestones:

```json
"goal": {
  "text": "Show you can hold the dragon's leash.",
  "steps": [
    {
      "id": "ledger",
      "label": "Get the wardens' ledger",
      "flag": ["talked_for_the_ledger", "snuck_the_ledger"],
      "doneLabel": { "talked_for_the_ledger": "Talked our way to the ledger", "snuck_the_ledger": "Snuck the ledger out" }
    },
    { "id": "chord", "label": "Learn the choir's chord", "flag": "learned_the_chord", "doneLabel": "Learned the choir's chord" },
    { "id": "answer", "label": "Find a true answer", "flag": ["answered_true", "answered_kind"] }
  ]
}
```

What each part is for, for players of about eight:

- **The sentence is the why.** A kid who drifted off looks up and knows what the party is doing,
  and a vote has something to argue about ("which way gets us the ledger?").
- **The milestones are a trail, not a checklist.** Every road ticks every one (below), so the
  screen does not list them ahead: that would be a list nobody can fail, and a small spoiler. It
  shows a pip for each and a thin line for how far along the chapter the party is (the shortest
  road left to an ending, `chapter-trail.ts`). A milestone is named only once it ticks, in its
  `doneLabel`: one past-tense line, or one per watched flag, so the trail plays back how *this*
  party did it. A step with several flags says the line of the first one set, in the order listed.
  No `doneLabel` and it says its `label`.
- **What the party can miss is the chances** (next section), not the milestones.

How it shows:

- **It shows itself.** The shared screen (the TV, or a phone's World pane) draws the sentence, the
  pips and the trail under the chapter's name, on the sky above the figures. Nobody has to tap to
  see it. On a phone it is one line, the sentence and the pips, that opens to the trail, the
  milestones done so far by name ("Still ahead" for the rest) and the chances. In a fight it folds
  to the sentence and the pips in the top corner. Read-aloud says the goal after the first scene's
  story; a tick is seen and chimed, never read out.
- **A step ticks when its flag is set**, or any one of a list. It is the same machinery as a bonus
  objective: author a `setFlag` where the thing visibly happens and point the step at it. A step
  may watch an `item` instead, while anybody holds it, when the chapter already hands one over for
  the thing (07l's ledger): one of the chapter's own `props`, given with `grantQuestItem`, so it
  cannot arrive already held or be refused at a full bag. The tick gets a moment on screen: its
  `doneLabel` in gold, a few sparks and a chime (under reduced motion, the gold only).
- **Every step is on the spine.** `content:validate` refuses a step that some path to a success
  ending can finish without ticking, naming the step and an ending that proves it. A failed roll is
  a path: word the step for what every party does ("Race for the caravan's stone") and tick it on
  both results, never for the success only some get. Set the flag on
  a scene every road walks, on each road's own result scene, or on every branch of a check or
  fight (a failed roll still did the thing). To tell the ways apart, give each way its own flag and
  its own `doneLabel` line rather than one flag for all. `optional: true` lifts the spine rule,
  names the step ahead with "(if you can)", and counts it apart in the pips. Use it rarely: a thing
  a party may miss is usually better as a chance.
- **Chapter-local flags only.** A route-set member can arrive already set from an earlier chapter,
  so the validator refuses one. Never put the flag on an ending scene: the chapter is over by then.
- **Written for scene 1.** The sentence is on screen before anything has happened, so it names
  nothing the party has not met on every way in, counts nothing, names no great stone and spoils
  nothing. One sentence, at most 90 characters; labels and done labels at most 40, no full stop.
  US spelling, no em dashes. A `label` is never shown ahead (except an optional step's), so it
  is for the tools and the summary; a `doneLabel` is shown once the thing has happened, so it may
  name whoever that scene introduced.
- **Spread the ticks.** The first a quarter of the way in, the last near the end. A step that ticks
  in scene 1 tells the table nothing.
- Only a chapter that is nothing but its ending (a preview's pause) goes without one.

## Chances: bonus objectives on screen

A chapter's `objectives` (bonus XP, at most 25% of `xpAward` between them) are the things a party
can get or miss, so they are what the goal card gives its room to. One the story mentions is a
**chance**:

```json
"objectives": [
  {
    "id": "goat",
    "label": "Found the miller's goat",
    "reveal": "scene_mill",
    "hint": "Find the miller's goat?",
    "flag": "found_the_goat",
    "xp": 10
  }
]
```

- **`reveal`** is the scene (or scenes) whose words mention it. Once the party has entered one,
  the TV and the phones show the `hint` beside the goal, until it is met or no road left can set
  its flag, when it quietly drops off. `content:validate` refuses a reveal scene the flag can no
  longer be set from, so a chance is never shown already missed.
- **`hint`** is what the screen asks: kid words with a question mark, at most 40 characters. The
  `label` stays past tense: it is what the screen says once met, and on the summary.
- **Met**, a chance gets the same moment as a milestone, with its XP, and stays on the card, gold,
  for the rest of the chapter. **Missed**, the summary says it is "Still out there", without
  scolding anybody.
- **No `reveal`** is a surprise: nothing shows until it is met, and then it is a "Bonus!" moment.
  Reveal a chance only where every party can try for it: `content:validate` refuses a reveal
  scene from which only a gated choice (species, class, flag, item or `when`) leads to the flag.
  One behind such a gate (Bramblewood's doorway and its view from above) stays a surprise, or the
  screen dangles something most tables cannot take. At the table, a chance behind a species or
  class gate nobody present meets reads as missed and drops off.
- **The narration makes the offer.** The reveal scene says, in its own words, what there is to
  find; the hint only keeps it in view. And the way to it is a real choice beside the main road:
  a chance every road takes is a milestone, and one no road visibly offers is a secret.
- Chances pay XP and nothing else. They do not cross into later chapters.

## Interactivity

The table should be playing, not only listening. Four rules, and the two numbers
`npm run content:pacing` reports for each chapter's spine (the shortest path to a success ending):

- **The goal is clear in scene 1.** The entry scene says what the party is here to do.
- **Never more than about three scenes in a row without something to decide.** The `read` column
  is the longest such run: scenes that are not a vote (two or more visible choices), a check or a
  fight. One-button beats and the ending count as reading. The section under the table names the
  scene each spine's longest run starts at.
- **Most spine checks are things the party does, not says.** The `doing` column counts them. A
  check's kind comes from its stat (`might`, `quick` and `clever` are doing; `heart` is
  talking) unless the check overrides it, for the times the stat misleads:

  ```json
  { "type": "check", "stat": "clever", "checkKind": "talking", "prompt": "Talk the troll out of his riddle!" }
  ```

- **New people arrive with a stake for the party.** The scene that introduces someone says what
  they want from the party, or what they can do for it.

Both numbers are a reading list, never a gate: the `!` marks under the table say where to look.
They read the spine only; a typical path's `read` in the table can run longer, so glance at it
too. Bare `npm run content:pacing` lists the Gemfall chapters; `npm run content:pacing -- --chapter ""`
lists every shipped chapter, and `--chapter bramblewood-` any one prefix.

## "Last time…" and "Where you left off"

A chapter's start no longer shows or reads a "Last time…" card: the goal is the one thing it puts
up, and the prologue and chapter plates carry the story so far. The campaign's `lastTime` lines
are still authored and validated, because the Story page in the adventure book is built from
them (#358), in the form:

```json
"lastTime": {
  "opener": "A brand new adventure starts tonight...",
  "lines": {
    "route_river": "You picked the River Road, east toward the crossing.",
    "ember_kept": { "holding": "facet_ember", "text": "...still in your pack...", "otherwise": "...not in your pack now." }
  }
}
```

- A campaign with `routeSets` needs `lastTime`, with **one line for every member** and no other
  key (`content:validate`). A party carrying none hears the `opener`.
- `lines` is in **story order**; the Story page shows the newest four a party carried. A
  chapter's first scene is read, then the goal ("Your goal: ...").
- A line that names a great stone reads the inventory: `{ holding, text, otherwise }`. A plain line
  may not name one. Never count the party, and in Gemfall no em dashes.
- Write each line so it is true for **every** way a party could have earned the flag (a road can
  be re-set by a later chapter; `funded_the_break` has four setters).

A screen that comes back partway (a resumed room, a reload, a phone back at the table) shows
"Where you left off": the goal, its ticks, and the first sentence of each of the last three scenes
the run walked. A scene whose words have variants or a `{token}` is passed over, so nothing is
quoted that differs by party. Nothing to author for it.

## Story plates: the prologue, chapter plates and epilogues

A campaign can open with paintings and the story told over them, before the table is asked to
decide anything. Full spec, with the art: [docs/story-plates.md](../docs/story-plates.md).

```json
"prologue": { "plates": [ { "art": "plates/riftlight/prologue-1", "narration": "The Exchange is..." } ] }
```

in the campaign file (3 to 6 plates, before the opening chapter's first scene), and in a chapter
to establish its setting and immediate situation (both Gemfall and Riftlight use one for every
later chapter, including road and pursuit variants):

```json
"plate": { "art": "plates/riftlight/finale", "narration": "You are back on the glacier..." }
```

- Each narration is **at most 45 words**, **the same for every party**: no `{token}`, no counting
  the party, no great stone, no em dash. A chapter plate sets the place and a concrete starting
  situation, without named introductions, solutions or outcomes. Creatures and unnamed local
  helpers may appear when the chapter opens with them. It must read true for every route in.
- A prologue introduces and raises the question; it never answers it, and in a sequel it never
  says how the last campaign ended.
- Every `art` is declared in `assets/manifest.json` → `storyPlates.ids`, and nothing else is
  (`tools/content/story-plates.test.mjs`). The opening chapter takes the prologue **or** a plate.
- A plate whose painting has not shipped is left out when the story plays, so content can land
  before its art. `npm run art:inventory` lists what is owed.

And at the other end, in the campaign file, an epilogue for each way it can end (2 to 4 plates,
after the ending scene's words and before the summary, on the completion that ends the campaign):

```json
"epilogues": [
  { "id": "heroes", "title": "The Heroes of Red Sky", "chapter": "gemfall-08", "endings": ["ending_heroes"],
    "plates": [ { "art": "plates/gemfall/epilogue-heroes-1", "narration": "The bells ring..." } ] }
]
```

- `endings` are ending scenes (`"choices": []`) of the campaign's last chapter (a graph
  campaign's: scenes with `endsCampaign`). Each ending leads into at most one epilogue; an ending
  none names goes straight to the summary. `title` is the name history gives the party, and the
  first plate wears it. Paintings are `plates/<campaign>/epilogue-<id>-<n>`.
- Same words rules as any plate. An epilogue may resolve (it is the ending), but it names only
  who and what its endings, every scene leading into them, or the prologue have already said:
  `content:validate` refuses any other capitalised name. Carry on from the ending's words, never
  repeat them, and end on a spark.
- The ending scene's own words head the summary and are read first, epilogue or not. Write them
  as the story's last page.

## The Story page (#358)

The adventure book's Story page lists each chapter a household has played in a campaign: its
goal's sentence, its priority-1 scene in the scene's own words, the `lastTime` lines for the
route-set flags that chapter decided, and the first sentence of the ending it closed on. Nothing
to author for it; it reads what is already here, so it is only as good as those are:

- A p1 scene and an ending are read later, away from the table, against the items the party held
  when each was shown: the engine keeps the bag a p1 scene's words read as it first opens
  (`RunState.revealHeld`), and an ending is read with the bag the chapter closed with. A variant
  whose `when` asks only `item`, `notItem` or `count` is read as it was; one that asks a flag, the
  purse or the party's size is left out, since those are gone by then. `{party}` reads "you". So
  the base narration of a p1 scene or an ending should stand on its own.
- An ending's first sentence (or two, when the first is a word or two) is all of it that is
  shown, so make it say where the party ended up.

## Class places (#311)

A class's room (the Dojo, the Academy, the Rookery, the Conservatory:
[docs/class-mastery.md §2](../docs/class-mastery.md)) is a scene that says which class it teaches:

```json
"dojo": {
  "type": "story",
  "narration": "The teacher has held the same door shut against the wind for forty years.",
  "classPlace": "thornguard",
  "choices": [{ "id": "back", "label": "Back to the square", "icon": "back", "goto": "rest_square" }]
}
```

While the scene is open, every seated hero who is not already that class may switch to it. Each
kid answers alone on their phone ("Be a Thornguard" or "Stay a Songkeeper", and a switch asks
"are you sure?"); there is no vote. The scene's own choices wait until every connected hero who
could switch has answered, and the shared screen shows who switched. A switch changes the worn
class and nothing else: stats stay, every class keeps its rank, and a failed campaign puts back
the class worn when it began.

- **`story` or `choice_point` only, never an ending, one class per scene.** `content:validate`
  refuses an unknown class, any other scene type, and a class place with no way on.
- **Gemfall has none.** It is pinned, and `content:validate` refuses one there.
- **Introduce the teacher on every visit.** A graph campaign's places can be reached in any order,
  so the room cannot lean on an earlier one (§2 of the design).
- **Enter it from a `rest` scene and come back to it.** The room is a side room, not a stop on the
  way: put it off the rest, never on the spine.

## The fitting stall (#312)

The Exchange's fitting stall ([docs/class-mastery.md §1](../docs/class-mastery.md)) lets a **new**
hero, one who has finished no chapter and not used it yet, swap class once, for free, to any class.
It is not a scene field: `rules.json` says where it stands and what the shared screen says there.

```json
"fittingStall": {
  "stands": [{ "chapterId": "gemfall-01", "sceneId": "scene_prologue_city" }],
  "keeper": "Madame Tuck",
  "narration": "Just inside the market gate is a fitting stall... The tailor is a frogfolk named Madame Tuck."
}
```

When a party with at least one new hero enters a scene it stands in, it runs exactly like a class
place: each new hero answers alone on their phone, and the scene's choices wait for every connected
one. A party with nobody new never sees it.

- **Where a campaign opens, at the Exchange.** A `story` or `choice_point` scene in a chapter with
  `index` 1, never an ending and never a class place; `content:validate` refuses the rest.
- **A scene whose only way on is one plain choice.** The way on waits for every new hero, so a vote
  or a gated choice there would be a decision the stall sits on; `content:validate` refuses both.
- **Introduce the keeper in `narration`.** The phone names her (`keeper`) only after the shared
  screen has.
- **It is shown in Gemfall**, so its words keep Gemfall's rules: US spelling, no em dash
  (`content:validate` checks the dash), never count the party.
- **Gemfall's files stay pinned.** Naming a Gemfall scene here changes no Gemfall file and re-takes
  no hash.

## The Bramblewood chapter is reference content

`campaigns/the-hollow-crown.json` and `chapters/bramblewood-01.json` are **the engine's reference
content, not the authored campaign.** Allen hand-writes the first real chapter himself, deliberately,
to learn what the format needs ([roadmap Chapter 3](../docs/roadmap.md#chapter-3--first-playable-)).
This one exists so that the loader, the schema validator, the scene renderer, and the dice have
something valid and complete to run against before that happens.

It is deliberately a superset of what one chapter normally uses: every non-combat scene type
(`story`, `check`, `choice_point`, `rest`), one `encounter`, species-gated choices for all six
species, a flag gate, an item gate, item grants, a quest item, a branch that reconverges, bonus
objectives, a revelation and a clue (`priority` 1 and 2), and — the one that matters — **a failed
roll that keeps the story going.** If a renderer handles this chapter, it handles anything.

It carries **two** rest scenes, and the difference between them is the point. `rest_lanternfall`
ends the chapter; `rest_mossbank` is a waypoint the party passes through on every route out of the
shrine. A banked stat point can only be spent at a Rest scene *while the run is still in play*
(`prepareStatPointSpend` refuses one outside `phase: "scene"`), so a chapter whose only rest is its
ending gives a levelled character nowhere to spend what they earned. Any real chapter wants at least
one of each.

Its two objectives watch `scouted_the_path` and `made_a_doorway` — flags the chapter already sets
from optional choices, because spec §8.2's rule is that an objective is *pointed at* a `setFlag` and
never given a mechanism of its own. Their 15 + 10 is exactly the 25%-of-`xpAward` ceiling, so the
shared budget is exercised rather than left with slack in it.

What it still does **not** have is a **setback ending** (spec §8.2). Every route through it
succeeds, so the halved award, the setback counter, and — through that counter — campaign failure
and the souvenir it leaves behind are all unreachable in play, though each is built and unit-tested.
Whoever writes the first authored chapter should give it an ending that declares
`"outcome": "setback"`; it is one key on one terminal scene.

## Rest scenes: indoors or out (`setting`, #625)

Every `rest` scene says where the party rests, and `npm run content:validate` refuses one that
does not ([docs/camp.md §3.2](../docs/camp.md#32-indoor-and-outdoor-rest-scenes)):

```json
"rest_mossbank": {
  "type": "rest",
  "setting": "outdoor",
  "art": "scenes/bramblewood/shrine",
  "narration": "The moss on the bank below the hill is warm where the sun got to it...",
  "choices": [...]
}
```

- **`"outdoor"`**: somewhere a campsite could be pitched. As the scene opens the shared screen
  crossfades from the scene's picture to the crew's full camp, pitched in the chapter's terrain
  (its `biome`'s family, or the plains while that family's backdrop is unpainted), with the
  narration on its plate as usual. The crew's shared camp spots can change from the phones.
- **`"indoor"`**: everywhere else, **including outdoor places no campsite fits**: a boat deck or a
  raft, a narrow ledge, a river floe, a climb, a paved city quay. The scene keeps its own picture,
  and the camp is packed down into it: each hero's bedroll and pack on the ground beside her. No
  tents, no campfire, no shared spots; each kid's own kit can still change.

Read the narration and the picture, not the keywords: "under the bridge" is outdoors, "a warm
room" is not. A rest whose words put the party somewhere far from the chapter's terrain (a glacier
chapter's ending on a foothills bank) is tagged indoor too, so the camp never contradicts the words.
An ending is a rest like any other. The field moves no flag, XP, item or route, but it does decide
whether the camp can be edited there, so tagging a Gemfall chapter re-takes its play pin
(`npm run content:pin`) and nothing else.

## Camp finds: `findForCamp` and `findForKit` (#618)

A chapter can hand the crew a piece for its camp, or every hero a piece for their own kit
([docs/camp.md §5.1, §5.4](../docs/camp.md#51-finds-pieces-handed-over-in-a-chapter)):

```json
"onSuccess": {
  "goto": "scene_awning_up",
  "narration": "The noodle cook rolls up her old striped awning and presses it into your hands.",
  "effects": [{ "type": "findForCamp", "pieceId": "find_noodle_awning", "rewardId": "riftlight-exchange-rift.noodle_awning" }]
}
```

- **The pieces live in `content/camp.json`**, with their art in `assets/manifest.json` → `camp`.
  A `findForCamp` names a crew piece whose `group` is `find`; a `findForKit` names a kit decoration
  whose `group` is `find`. A crew piece can never be a kit find, nor the other way round (§12.1).
- **The `rewardId` is the piece's offer for this chapter**, declared in the piece's `offers` in
  `content/camp.json`. It is the find's identity for good: the crew gets the piece the first time
  and nothing for that reward again, however the party comes back. Never a scene id, and never
  changed once a chapter ships. A crew that already owns the piece from another reward gets 1 Dash
  Cash; a hero who already has a kit piece gets nothing more, and never Dash Cash.
- **In a graph campaign, offer it on every way in, with one `rewardId`.** A place can be reached in
  more than one order, so a find there goes on each way into it, and every one of them names the
  same offer. A piece has at most one offer per chapter, so the gate holds this for you.
- **A find is a bonus, never a gate.** Nothing in a chapter can test for it, and no choice waits on
  it.
- **A find rewards something done**, not a thing lying on the floor: helping at the Saltrot steps
  earns the awning, calming the ducklings earns a feather. It lands on the scene that shows the
  result, like any other choice's effect.
- **The narration names the thing, never the camp.** "Grandmother Winkle presses a striped awning
  into your hands" reads true for every party; "for your camp" does not, and the phone's "For the
  camp!" notice says it instead.
- **A few per campaign, not per chapter.** Roughly one find every two chapters keeps each one an
  event. The Practice Meadow and the first chapter of every `growsCamp` campaign hand one over on
  their spine (§5.3).

`npm run content:validate` fails a find that names no find piece of the right catalog, a
`rewardId` that is not that piece's offer for the chapter, and a catalog whose ids, groups, shop
prices or milestones disagree with the manifest or with each other.

## Look finds: `findLook` (#669)

A chapter can hand every seated hero a look of her own: a colour, a special, a nameplate frame or a title
([docs/hero-looks.md §6](../docs/hero-looks.md#6-unlocks)):

```json
"onEnter": [{ "type": "findLook", "looks": ["songbird"], "rewardId": "riftlight-ashspan-bridge.songbird" }]
```

- **The looks live in `content/looks.json`**, each with `"unlock": { "from": "found" }`. Every
  hero gets each special, frame and title named, and the coat of her own species, so **a coat
  find names one coat for every species**. A special (Aurora's sparkles) is every species' at once.
- **The `rewardId` is `<chapter id>.<name>`**, the same wherever the chapter authors it (a success
  and an assisted branch, every way into a graph place). A hero who already holds a look gets
  nothing more, ever: a replay, a revisit or a second way in gives nothing new.
- **The same house rules as a camp find**: a bonus, never a gate (nothing can test for it); a
  reward for something done, on the scene that shows it; the narration names the thing ("Tilly
  ties a songbird ribbon around your wrist", "tiny sparkles settle on all of you"), never the
  look or the book, which the phone's notice names. Cosmetic: it moves no flag, XP or route.
- **A few, not many.** Today: the Tracker (`riftlight-exchange-rift`, reading the tracks well),
  the Songbird frame (`riftlight-ashspan-bridge`, with Tilly's ribbon) and Aurora, the sparkle
  special (`riftlight-hidden-glacier-rift`, answering the seam).

`npm run content:validate` fails a find naming a look that is not a found one, a coat find short of
a species, or a reward that is not the chapter's, and warns of a found look no chapter hands over.

## Camp friends: `befriend` (#624, #626)

A chapter can let a creature the party met join the crew as a friend
([docs/camp.md §4.4](../docs/camp.md#44-friends)). The friends live in `content/camp.json` →
`friends`, each with its figure, name, a few one-sentence `reactions` and its `offers`, one per
chapter, exactly as a find's.

```json
"choices": [
  { "id": "come", "label": "Ask the otter to come along", "icon": "heart", "goto": "scene_ditch_otter_along",
    "effects": [{ "type": "befriend", "friendId": "silver_otter", "rewardId": "gemfall-02.otter" }] },
  { "id": "goodbye", "label": "Say goodbye to the otter", "icon": "hand", "goto": "scene_ditch_otter_goodbye" }
]
```

- **A friend belongs to nobody in the story**: no owner, no job, no later scene of its own. Grep
  every later chapter for the creature before adding it; a later appearance means pick another
  creature, never rewrite the story (§12.6). A creature its keeper gives away freely counts as
  belonging to nobody (the duckling Tilly hands over). The goat kid of Exchange Rift fails this
  (it goes home to the yeti herder's herd and is met again), so the kid goat friend is a
  different kid: the spotted one the herder gives away in `riftlight-glacier-survival`, always
  named so that no later scene with the herder's goat kid reads as her.
- **A choice, never a variant**: "Come along" carries the `befriend`, beside an ungated "Say
  goodbye" with no effects. Each lands on a scene of its own that shows the result (the friend
  climbs into a pack; the friend waves off, never sadly), and both then go on to the same scene,
  so nothing later depends on it.
- **On the spine**: the scene that asks stands on every way through the chapter, so every party is
  offered the friend once, under the one `rewardId`. The friend is in that scene's `cast`, and
  the words name the creature, never the camp.
- **Its painted box** goes in `FRIEND_PAINT` (`packages/client/src/world/camp-friends.ts`), which
  `tools/art/camp-art.test.ts` measures; a friend over 75 cm tall needs the camp-boxes tests'
  roomy spot 0.

`tools/content/camp-befriends.test.mjs` holds every authored befriending to these rules, and
`packages/server/src/handlers/camp-befriend-chapters.test.ts` plays each one to the crew owning
the friend.

## Creature homes: `habitats.json` (#813)

Creature Concentration's habitat mode pairs a creature with its home. `content/habitats.json` has
one entry per creature in the Field Guide: the `home` the game shows, `alsoHomes` (every other
place canon puts it, and the biome around a location home) and a one-sentence `explanation`,
written by a person for a child to hear. After moving a creature in canon, or adding one, update
its entry: `tools/content/habitats.test.ts` fails when the two disagree.

The game only deals a pair the household has found both halves of. Creatures that share a shown
home are both left out, and no board offers a home where another of its creatures also lives.

## Conventions the schema cannot state

- **Player-facing text uses US spelling** (color, gray, traveled, center, defense, realize, mom,
  cozy). `tools/content/spelling.test.mjs` scans narration, labels, prompts, names, descriptions,
  and `variants[].text` in chapters, the generated JSON here, and `canon/*.yaml`, never ids, and
  fails naming file, line, field, and the fix. Exceptions: "Sunbloom Potion", "afterwards".
- **Icons are short slugs** (`fist`, `wing`, `eye`, `spark`, `hand`, `flame`, `key`, …), never file
  paths. The client resolves a slug to an inline SVG, so every element gets an icon (spec §11).
  One slug namespace covers rules, choices, and items alike, so there is exactly one icon lookup
  in the client.
- **A scene with an empty `choices` array ends the chapter.** The `Chapter` type has no terminal
  marker, and this is the only representable one. `rest_lanternfall` is that scene here, which
  matches spec §6.1 — Rest *is* the end-of-session beat. Every chapter needs at least one, and every
  other scene must lead somewhere; the validator enforces both. Note what follows: a rest scene with
  choices is a waypoint and a rest scene without them is the ending, so the *same scene type* means
  two different things depending on one array. `rest_mossbank` and `rest_lanternfall` are both here
  so a renderer cannot pass by handling only one of them.
- **`items.json` and `bestiary.json` are generated — do not edit them.** Both are projections of
  `canon/*.yaml`, which is the source of truth ([canon contract](../docs/canon-contract.md)). Run
  `npm run canon:items` / `npm run canon:bestiary`; CI regenerates and fails on any diff. They carry
  a `$comment` saying as much, and `$`-prefixed keys are not items — `itemCatalog()` in
  `@kad/shared` is the one place that rule is written down.
- **An item is authored in one of two places, and the test is ownership.** The world owns a
  honeycake, so it lives in `canon/items.yaml` with a `mechanics` block. One chapter owns the rusted
  key that opens its own door, so it lives in that chapter's `props` (D7). Both project into
  `items.json`, because a quest item outlives the chapter that granted it and an inventory screen
  still has to name it — so the ids may not collide, and the generator refuses it if they do.
- **A chapter names its monsters; it does not restate their stats.** `"creature": "will_o_wisp"` is
  the whole spec, and the loader fills `count`, `name`, `art` and the five numbers from
  `bestiary.json`. Writing a stat is an *override* and means it; writing one that merely repeats
  canon's own value is a validation failure, because that is the duplication this replaced.
- **Trinkets stay small on purpose.** +1 to a stat, +1 step, +2 max HP, one reroll per encounter —
  and nothing bigger, ever. The level-up transformation is the reward the game is built around and
  no item may compete with it (spec §9.3).
- **`levelXp` holds the nine thresholds *above* level 1.** `levelXp[n]` is the total XP needed to
  reach level `n + 2`, and the cap is `levelXp.length + 1`. That is what `levelForXp()` and
  `maxLevel()` in `packages/shared/src/rules.ts` implement, and it is why the array does not start
  with a `0` — a leading zero would hand every character level 2 for free.
- **XP is a chapter award.** `xpAward` is the payout; the single `grantXp` in the reference chapter
  is a small exploration bonus, kept small so that exploring and talking stay worth about as much as
  fighting (spec §8.1).

## Field Guide tags: `discovers`

Any scene (story, check, choice point, rest, encounter) may carry `"discovers": ["creature.embermoth", "npc.pib"]` —
canon ids that the Field Guide fills in when the party enters that scene. Valid ids are exactly the keys of
`entries` in `content/field-guide.json` (`creature.*`, `biome.*`, `location.*`, `character.*`, `npc.*`,
`individual.*`, `faction.*`, `class.*`; features and routes are not in the guide). `npm run content:validate` fails with the
chapter and scene named if an id is unknown or repeated within a scene.

Four things are discovered **without** a tag, by `packages/shared/src/discoveries.ts`: the chapter's `biome`
(when the chapter starts), every `creature` in an encounter's `enemies` (when the fight's scene is entered),
a class place's own `location.*` entry and the `class.*` it teaches (when a scene marked `classPlace` is
entered), and the `class.*` of every hero at the table (when a chapter starts, or a hero's class changes).
Tag only what those rules miss.

Guidance:

- Tag a thing when the scene lets the kids actually **meet** it (see it, talk to it, stand in it), not when it is
  merely mentioned in passing narration.
- Do not tag protected mysteries: if the story withholds what something is, leave it out until the scene that
  reveals it.
- Tag the scene where the meeting happens, not an earlier one that only foreshadows it.

## Who is on stage: `cast`

`npm run content:cast:mentions` reports prose that names a known manifest cast figure, entity or
chapter-local nameplate without a matching figure in that scene's cast. Use
`-- --chapter bramblewood-01` to filter by chapter ID prefix, or `-- --json` for findings with
the source text and field location. It also reads check prompts, choice labels, variants and
branch narration, skips encounters (which draw their own enemies), and marks scenes already
at the three-entry cap. This is advisory, like `content:pacing`: memories, remote speakers,
conditional variants and generic roles can all produce candidates that should stay uncast.
It matches complete names and singular entity IDs with spaces in place of underscores or
hyphens; it does not infer nicknames, plurals, pronouns, presence on later scenes, or missing art.
Read every scene before editing; a clean report is not proof of complete casting.

A story, check, choice-point or rest scene may say who is standing there with the party. The shared
screen draws them opposite the heroes, the heroes turn to face them, and they walk in when they arrive
and out when the story leaves them behind. Without it, meeting a selkie professor looks exactly like
reading about one.

```json
"cast": [
  { "figure": "entities/selkie", "name": "Professor Tidewell" },
  { "figure": "characters/dragonling", "name": "Grandmother Tull", "size": "small" }
]
```

- `figure` is a path under `assets/`: `entities/<id>` (a creature or people's figure),
  `characters/<species>` (that playable species' fledgling art, for NPCs of the party's own kinds), or
  `cast/<id>` (a named character's own figure, `assets/cast/<id>/assembled.png`). `npm run
  content:validate` fails, naming the expected file, if the art is not there.
- `name` is the nameplate (32 characters at most). Omit it for an unnamed creature.
- Every figure stands at its **true height** beside the party (canon `height_cm`, or `heightCm` on a
  `cast/` figure in `assets/manifest.json`), so a teapot-sized sprite is a sixth of a faun and a troll
  towers over both. A big guest shrinks the stage a little (never below 85% of true size); a huge one
  overflows the frame instead: a dragon stands on the ground and runs off the top, a cloud whale runs
  off the right, with its name kept on screen. Overflow direction comes from the art's shape, or from
  `figureOverflow` in `assets/manifest.json`.
- `size` is only for when *this* character is not the usual size for their figure: a faun child
  (`"small"` on `entities/faun`), a manticore cub. It moves the figure's height to the nearest point
  inside that band, so a size that restates the figure's own band changes nothing. Leave it off
  otherwise.
- `stance` overrides how the figure occupies the scene: `standing` (feet on the ground), `hovering`
  (held about two feet off the ground, bobbing), `flying` (held about six feet up, drifting, whatever its size) or `swimming` (the ground line is a
  water line hiding the lower body). Defaults to the figure's canon stance. A griffin landed in one
  scene and in flight in the next.
- Three at most, and never a party member.
- `npm run content:cast` lists the scenes that name someone the chapter casts elsewhere without casting them
  there. A reading list, not a gate: a mention is fine, someone standing there is not.

Guidance:

- Cast who is **physically there and part of the moment**. Not who is mentioned, remembered, far away,
  or a crowd in the background. Same rule as `discovers`, applied to every scene they stand in rather
  than only the first.
- **Keep figure and name identical across consecutive scenes.** The stage keys a cast member on the
  pair, so the same pair stays put while a changed one walks off and a "new" one walks on.
- `discovers` and `cast` are different facts and often sit together: the scene where the kids first
  meet Mortar discovers `npc.stone_troll` and casts Mortar; the next four scenes only cast him.
- Characters who still stand in for a generic figure (Tidewell as `entities/selkie`) are listed in
  [`docs/briefs/story-cast-art.md`](../docs/briefs/story-cast-art.md), which commissions their own.

## A rift in view: `rift` (#401)

A story, check, choice-point or rest scene may say a rift is standing in front of the party. Every
screen then draws the painted tear (`rift_neutral`) on the floor line, in the gap between the party
and the cast, or just past the party when nobody else is there. It is the same colourless shimmer on
the TV and every phone: a scene's rift has no rules of its own, so there is no Riftlight to read in
it. The colours belong to the journey graph's rift edges, and only the lobby's list of ways on
shows them, on a Starweaver's phone.

```json
"quay":    { "type": "choice_point", "rift": "steady",   "narration": "Two stacks of crates lean toward a thin fold in the air." },
"shimmer": { "type": "story",        "rift": "open",     "narration": "The fold opens." },
"through": { "type": "story",        "rift": "collapse", "narration": "Behind you the fold pinches shut." }
```

- Around the tear the stage draws a deep hole, a soft mist, a still arch line and two rings that turn
  opposite ways, standing on the ground like a doorway. They only turn: nothing ripples, spirals,
  breathes or flickers, because those are the Riftlight rules' own patterns and this shimmer must not
  teach one.
- `"steady"`: the rift is there, shimmering.
- `"open"`: it unfolds once as the scene opens, with the `rift-open` cue, then shimmers.
- `"collapse"`: it folds shut once as the scene opens, with the `rift-collapse` cue, then is gone.
- Under reduced motion nothing unfolds or folds: an opening rift is simply there, a collapsing one
  simply gone.
- Never on a fight: the schema refuses it there, because the board draws its own ground.

Guidance:

- Tag the scenes where the narration puts the rift **in front of the party**, the way `cast` is for
  who is physically there. A rift only mentioned, remembered, sealed behind ice or left behind is not
  in view.
- **Tag every scene it stays in view for**, not only the one that introduces it, or it blinks out and
  back as the story moves on. Mark `"open"` and `"collapse"` on the scene where the narration says it
  happens, and leave the rift off the scenes after it has gone.
- A backdrop never paints the rift (Riftlight art brief, Part C): this is what draws it.
- The stage draws one tear. A scene with a pair of folds (the whale road) shows one and says two.
