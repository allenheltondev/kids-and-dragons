/**
 * Kids & Dragons - content validator.
 *
 * The machine gate for authored content, and the sibling of tools/art/verify.py.
 * Every file under content/ is checked against its JSON Schema in schemas/, and
 * then against the cross-file rules a schema cannot express: that the scene graph
 * actually connects, that every itemId is in the catalog, that every campaign
 * lists chapters that exist.
 *
 * The rule this exists to enforce (architecture §5, roadmap "Schema validation in CI"):
 *
 *     A malformed chapter fails the build, never the play session.
 *
 * This module is the checking: `validateContent(set, options)` judges a content
 * tree held in memory (content-set.ts) and returns what it found. The command
 * line is tools/content/validate.mjs, which loads the tree from disk, prints the
 * report as it is made and exits on the result:
 *
 *     npm run content:validate            # everything
 *     node tools/content/validate.mjs     # same thing
 *
 * Requires: ajv, ajv-formats (root devDependencies).
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { AnySchema, ErrorObject, Options as AjvOptions, ValidateFunction } from "ajv";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

import { isGated, reachableScenes } from "../../packages/shared/src/chapter-graph.ts";
import { canonicalJson } from "../../packages/shared/src/play-shape.ts";
import { conditionRefs, lintChapterText, unbackedCosts, unbackedSceneCharges } from "../../packages/shared/src/condition-lint.ts";
import { sceneExits } from "../../packages/shared/src/scene-exits.ts";
import { slowBlockProblems } from "../../packages/shared/src/buffs.ts";
import { chapterStartDiscoveries, sceneDiscoveries } from "../../packages/shared/src/discoveries.ts";
import { goalStepFlags, stepsOffTheSpine } from "../../packages/shared/src/chapter-goal.ts";
import { chanceRevealScenes, scenesThatCanStillSet } from "../../packages/shared/src/chapter-trail.ts";
import { checkEncounterEnvironment } from "../../packages/shared/src/environment.ts";
import { MUSIC_SPECS } from "../../packages/client/src/audio/paths.ts";
import { RIFT_ACTION_KINDS, campaignMode, journeyFlags, parseCampaignGraph, riftActionWays } from "../../packages/shared/src/campaign-graph.ts";
import { chapterFlagWrites, duplicateJsonKeys, lintCampaignGraph } from "../../packages/shared/src/campaign-graph-lint.ts";
import { graphFingerprint, graphProofPath, stableHash } from "../../packages/shared/src/graph-proof.ts";
import { prerequisiteProblems } from "../../packages/shared/src/campaign-prerequisites.ts";
import { plateProblems } from "../../packages/shared/src/story-plates.ts";
import { factTestProblems } from "../../packages/shared/src/world-state.ts";
import { helpProblems } from "../../packages/shared/src/help.ts";
import { DEED_OWNERS, TIER_IDS } from "../../packages/shared/src/types/domain.ts";
import { BUILT_IN_ICON_IDS } from "../../packages/shared/src/icon-registry.ts";
import { chapterLines } from "../voice/inventory.ts";
import { scriptReport } from "../voice/script.ts";
import { collectCharacters, voiceClashes } from "../voice/cast/sheet.ts";
import { sourcesFrom } from "../voice/cast/sources.ts";
import { routeSetConflicts } from "./route-paths.mjs";
import { classPlaceReach, classPlaceVerdict, loadAllowList as loadClassPlaceAllow } from "./class-places.mjs";
import { campCatalogProblems, chapterBefriends, chapterFinds } from "./camp-catalog.mjs";
import { chapterLookFinds, looksCatalogProblems } from "./looks-catalog.mjs";
import { LADDER as TRIVIA_LADDER, TRIVIA_DIR, triviaBankProblems } from "./trivia-bank.mjs";
import { TRIVIA_GROUPS } from "../../packages/shared/src/types/trivia.ts";
import { MILESTONE_KIT_PIECES } from "../../packages/shared/src/camp-milestones.ts";
import type { AuthoredEnemySpec, Bestiary } from "../../packages/shared/src/bestiary.ts";
import type { AbilityCatalog } from "../../packages/shared/src/encounter.ts";
import type { FieldGuide } from "../../packages/shared/src/field-guide.ts";
import type { HabitatCatalog } from "../../packages/shared/src/types/habitats.ts";
import type { GraphProof } from "../../packages/shared/src/graph-proof.ts";
import type { HelpContent } from "../../packages/shared/src/help.ts";
import type { CampCatalog } from "../../packages/shared/src/types/camp.ts";
import type { Campaign, Chapter, ChapterRoute, Effect, EncounterEnvironment, EncounterMap, EnvironmentVariant, Scene } from "../../packages/shared/src/types/chapter.ts";
import type { ItemCatalog, RulesContent } from "../../packages/shared/src/types/domain.ts";
import type { LookCatalog } from "../../packages/shared/src/types/look.ts";
import type { WorldMap, WorldTile } from "../../packages/shared/src/types/world.ts";
import type { CastSheet } from "../voice/cast/sheet.ts";
import type { ClassPlaceAllowList } from "./class-places.mjs";
import type { ContentSet } from "./content-set.ts";

/**
 * The art itself is always this checkout's, whichever tree is being judged: a
 * staged test tree may carry the manifest and not the megabytes of PNG a cast
 * figure points at.
 */
const REPO_ASSETS = fileURLToPath(new URL("../../assets", import.meta.url));

/** Whether `assets/<path>` is in this checkout. Asked once per path: a run asks about the same figures in scene after scene. */
const repoAssetSeen = new Map<string, boolean>();
function repoAssetExists(path: string): boolean {
  let found = repoAssetSeen.get(path);
  if (found === undefined) {
    found = existsSync(join(REPO_ASSETS, path));
    repoAssetSeen.set(path, found);
  }
  return found;
}

/**
 * The checker's own fingerprint: the route search and every shared file it
 * imports, followed from the source. A proof walked by any other checker is
 * walked again, so changing the checker re-proves every campaign.
 */
let checker: string | null = null;
export function checkerFingerprint(): string {
  if (checker !== null) return checker;
  const src = fileURLToPath(new URL("../../packages/shared/src/", import.meta.url));
  const seen = new Set<string>();
  const queue = ["campaign-graph-lint.ts", "graph-proof.ts"];
  const texts: string[] = [];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (seen.has(file)) continue;
    seen.add(file);
    // Proofs are shared across checkouts: Windows newlines and separators
    // must hash exactly like the Linux source that produced the proof.
    const text = readFileSync(join(src, file), "utf8").replace(/\r\n/g, "\n");
    texts.push(`${file}\n${text}`);
    for (const [, spec] of text.matchAll(/from\s+"\.\/([^"]+)"/g)) {
      const next = join(dirname(file), spec ?? "").replaceAll("\\", "/").replace(/\.js$/, ".ts");
      queue.push(next.endsWith(".ts") ? next : `${next}.ts`);
    }
  }
  checker = stableHash(texts.sort().join("\0"));
  return checker;
}

// ----------------------------------------------------------------------------- report

/** How to judge a tree. Everything is optional: the defaults are the gate as CI runs it. */
export interface ValidateOptions {
  /**
   * Record each clean graph walk in `content/graph-proofs/` (shared
   * `graph-proof.ts`). The command line does, unless told `--no-write-proofs`.
   * Without it a missing or stale proof is walked and passes, unrecorded: the
   * proof is a cache nobody commits, and what guarantees that a shipped
   * package carries a current one is the build (`infra/build.mjs`), not this.
   */
  writeProofs?: boolean;
  /** Called with each proof as it is written into the set, so the command line can put it on disk. */
  write?: (path: string, text: string) => void;
  /**
   * `false` skips the class-place check. For test harnesses whose subject is
   * something else and which drop a graph campaign into a content copy;
   * nothing in CI or the repo scripts sets it.
   */
  classPlaces?: boolean;
  /** Graph campaigns allowed to lack class places until #315. Defaults to tools/content/class-place-allow.json. */
  classPlaceAllow?: ClassPlaceAllowList;
  /** The checker fingerprint a graph proof must carry. Defaults to this checkout's. */
  checker?: string;
  /** A directory to keep compiled schemas in across processes (see `loadSchemas`). */
  schemaCacheDir?: string | null;
  /** Called with each event as it is made, so a report can be printed while the gate runs. */
  onEvent?: (event: ReportEvent) => void;
}

/** One thing wrong with the tree. Any finding fails the gate. */
export interface Finding {
  /** Repo-relative path of the file it is in. */
  file: string;
  /** JSON pointer into the file, `/` for the file itself. */
  at: string;
  /** The scene the pointer is inside, when it is inside one. */
  scene?: string;
  /**
   * The check that raised it (`schema`, `chapter`, `campaign`, `voice-cast`…),
   * with the problem's own code after a slash where it leads with one
   * (`campaign/DUPLICATE_KEY`).
   */
  rule: string;
  message: string;
  /** What to do about it, when the check knows. */
  hint?: string;
}

/** Something worth saying that does not fail the gate. */
export interface Warning {
  rule: string;
  label: string;
  detail?: string;
}

/** What the gate says, in the order it says it. */
export type ReportEvent =
  | { kind: "title" }
  | { kind: "section"; title: string }
  | { kind: "pass"; label: string }
  | ({ kind: "fail" } & Finding)
  | ({ kind: "warn" } & Warning)
  | { kind: "summary"; passed: number; warnings: number; failures: number };

export interface ValidationResult {
  /** No findings. */
  ok: boolean;
  /** The exit code the command line gives: 0, or 1 on any finding. */
  code: 0 | 1;
  findings: Finding[];
  warnings: Warning[];
  /** How many checks passed. */
  passed: number;
  /** The whole report, for `renderReport`. */
  events: ReportEvent[];
  /** Proofs written under `writeProofs`. */
  written: { path: string; text: string }[];
}

/** What the gate reads of assets/manifest.json. */
interface AssetManifest {
  biomes?: string[];
  backgroundOnlyBiomes?: string[];
  storyProps?: { ids?: string[] };
  paintedIcons?: { ids?: string[] };
  nameplateFrames?: unknown;
  camp?: unknown;
  castFigures?: unknown[];
}

/**
 * One run of the gate: the tree being judged, how it was asked to judge it,
 * and everything it has said so far.
 *
 * What the gate says is a list of events, in order: a section heading, a
 * pass, a failure, a warning. The command line prints each as it is made
 * (`options.onEvent`), and `renderReport` turns the same list into the same
 * text afterwards, so a caller in the same process reads exactly what a
 * terminal would have shown.
 */
class Report {
  readonly set: ContentSet;
  readonly writeProofs: boolean;
  readonly write: ((path: string, text: string) => void) | null;
  readonly classPlacesOff: boolean;
  readonly classPlaceAllow: ClassPlaceAllowList;
  readonly checker: string;
  readonly schemaCacheDir: string | null;
  readonly onEvent: ((event: ReportEvent) => void) | null;

  readonly assetRegistry: AssetManifest;
  readonly storyPropIds: ReadonlySet<string>;
  readonly interactionIconIds: ReadonlySet<string>;

  readonly events: ReportEvent[] = [];
  readonly findings: Finding[] = [];
  /** `<file><pointer>` per failure: what "has anything failed yet" is asked of. */
  readonly failures: string[] = [];
  readonly warnings: Warning[] = [];
  readonly written: { path: string; text: string }[] = [];
  passed = 0;
  /** The check now running, which every finding it raises is filed under. */
  rule = "load";

  constructor(set: ContentSet, options: ValidateOptions) {
    this.set = set;
    this.writeProofs = options.writeProofs === true;
    this.write = options.write ?? null;
    this.classPlacesOff = options.classPlaces === false;
    this.classPlaceAllow = options.classPlaceAllow ?? loadClassPlaceAllow();
    this.checker = options.checker ?? checkerFingerprint();
    this.schemaCacheDir = options.schemaCacheDir ?? null;
    this.onEvent = options.onEvent ?? null;

    this.assetRegistry = set.json(MANIFEST) as AssetManifest;
    this.storyPropIds = new Set(this.assetRegistry.storyProps?.ids ?? []);
    const paintedIconIds = new Set(this.assetRegistry.paintedIcons?.ids ?? []);
    this.interactionIconIds = new Set([...paintedIconIds, ...BUILT_IN_ICON_IDS]);
  }

  emit(event: ReportEvent): void {
    this.events.push(event);
    this.onEvent?.(event);
  }

  /** Runs one check, filing whatever it raises under `rule`. */
  under<T>(rule: string, check: () => T): T {
    const outer = this.rule;
    this.rule = rule;
    try {
      return check();
    } finally {
      this.rule = outer;
    }
  }

  section(title: string): void {
    this.emit({ kind: "section", title });
  }

  ok(label: string): void {
    this.passed += 1;
    this.emit({ kind: "pass", label });
  }

  /** @param file repo-relative path @param path JSON pointer @param problem what is wrong */
  fail(file: string, path: string, problem: string, hint?: string | null): void {
    this.failures.push(`${file}${path}`);
    const finding: Finding = { file, at: path || "/", rule: ruleOf(this.rule, problem), message: problem };
    const scene = sceneOf(path);
    if (scene) finding.scene = scene;
    if (hint) finding.hint = hint;
    this.findings.push(finding);
    this.emit({ kind: "fail", ...finding });
  }

  warn(label: string, detail?: string): void {
    const warning: Warning = { rule: this.rule, label };
    if (detail) warning.detail = detail;
    this.warnings.push(warning);
    this.emit({ kind: "warn", ...warning });
  }
}

/** `chapter`, or `campaign/DUPLICATE_KEY` where the problem leads with its own code. */
function ruleOf(rule: string, problem: string): string {
  const code = /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+): /.exec(problem);
  return code ? `${rule}/${String(code[1])}` : rule;
}

/** The scene a JSON pointer is inside, if it is inside one. */
function sceneOf(pointer: string): string | null {
  return /(?:^|\s)\/(?:scenes|resumeInteractions)\/([^/\s]+)/.exec(pointer)?.[1] ?? null;
}

const PLAIN = { red: "", green: "", yellow: "", dim: "", bold: "", reset: "" };
const COLOR = { red: "\u001b[31m", green: "\u001b[32m", yellow: "\u001b[33m", dim: "\u001b[2m", bold: "\u001b[1m", reset: "\u001b[0m" };

/** One event as the lines a terminal shows for it. */
export function formatEvent(event: ReportEvent, color = false): string[] {
  const { red: RED, green: GREEN, yellow: YELLOW, dim: DIM, bold: BOLD, reset: RESET } = color ? COLOR : PLAIN;
  switch (event.kind) {
    case "title":
      return [`${BOLD}Kids & Dragons - content validate${RESET}`, `${DIM}schemas: ${SCHEMAS}   content: ${CONTENT}${RESET}`];
    case "section":
      return [`\n${BOLD}${event.title}${RESET}`];
    case "pass":
      return [`  ${GREEN}pass${RESET}  ${event.label}`];
    case "fail":
      return [
        `  ${RED}FAIL${RESET}  ${event.file}`,
        `        at:      ${event.at}`,
        `        problem: ${event.message}`,
        ...(event.hint ? [`        ${DIM}${event.hint}${RESET}`] : []),
      ];
    case "warn":
      return [`  ${YELLOW}warn${RESET}  ${event.label}`, ...(event.detail ? [`        ${event.detail}`] : [])];
    case "summary": {
      const warn = event.warnings ? `   ${YELLOW}${String(event.warnings)} warnings${RESET}` : "";
      const bad = event.failures ? `   ${RED}${String(event.failures)} FAILED${RESET}` : "";
      return [
        `\n${BOLD}${"-".repeat(60)}${RESET}`,
        `${GREEN}${String(event.passed)} passed${RESET}${warn}${bad}`,
        event.failures
          ? `\n${RED}${BOLD}FAILED${RESET} - content is broken. A malformed chapter fails the build, never the play session.`
          : `\n${GREEN}${BOLD}PASS${RESET} - schemas and scene graphs are clean.`,
      ];
    }
  }
}

/** The whole report as the command line prints it. */
export function renderReport(result: Pick<ValidationResult, "events">, color = false): string {
  return result.events.flatMap((event) => formatEvent(event, color)).map((line) => `${line}\n`).join("");
}

// ----------------------------------------------------------------------------- loading

const CONTENT = "content";
const SCHEMAS = "schemas";
const MANIFEST = "assets/manifest.json";

/** `content/chapters/bramblewood-01.json` → `bramblewood-01`. */
const idOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1).replace(/\.json$/, "");

/** A JSON object whose shape nothing has vouched for yet. */
type Json = Record<string, unknown>;

/**
 * Every `.json` file in a directory, parsed, as the cast sheet's builder reads
 * them. Throws on a directory that is not there, and on a file that does not
 * parse, as reading them from disk does.
 */
function jsonIn(set: ContentSet, dir: string): Json[] {
  if (!set.hasDir(dir)) throw new Error(`ENOENT: no such file or directory, scandir '${dir}'`);
  return set.list(dir).map((file) => set.json(file) as Json);
}

/**
 * The file parsed, or null with the failure reported. `T` is what the caller
 * expects once the file's schema has passed it; until then it is a claim.
 */
function readJson<T>(rep: Report, path: string): T | null {
  try {
    return rep.set.json(path) as T;
  } catch (err) {
    rep.fail(path, "", `not valid JSON - ${(err as Error).message}`);
    return null;
  }
}

/** ajv error -> one human line. Its own message is usually good; params add the detail. */
function describe(err: ErrorObject): string {
  const p = (err.params ?? {}) as { additionalProperty?: string; missingProperty?: string; allowedValues?: unknown[]; limit?: unknown; pattern?: string };
  const extra = [
    p.additionalProperty && `unknown property "${p.additionalProperty}"`,
    p.missingProperty && `missing "${p.missingProperty}"`,
    p.allowedValues && `allowed: ${p.allowedValues.join(", ")}`,
    p.limit !== undefined && `limit ${String(p.limit)}`,
    p.pattern && `pattern ${p.pattern}`,
  ]
    .filter(Boolean)
    .join("; ");
  return extra ? `${String(err.message)} (${extra})` : String(err.message);
}

// ----------------------------------------------------------------------------- schema pass

const SCHEMA_NAMES = ["rules", "items", "chapter", "campaign", "map", "abilities", "world", "help", "camp", "looks", "trivia", "trivia-ladder", "habitats", "voice-script", "voice-cast", "voice-lexicon"] as const;
type SchemaName = (typeof SCHEMA_NAMES)[number];
const AJV_OPTIONS = { allErrors: true, strict: true, allowUnionTypes: true } as const;

/** The compiled schemas: an ajv instance, or the standalone code read back from the cache. */
interface Schemas {
  getSchema(name: string): ValidateFunction | undefined;
}

function compileSchemas(schemas: readonly (readonly [string, AnySchema])[], options: AjvOptions = {}): Ajv2020 {
  const ajv = new Ajv2020({ ...AJV_OPTIONS, ...options });
  addFormats(ajv);
  for (const [name, schema] of schemas) ajv.addSchema(schema, name);
  return ajv;
}

/**
 * The schemas, as something with `getSchema(name)`.
 *
 * Compiling them is about 0.4 s, which is most of what a run costs when a test
 * spawns the gate over copies of the same schemas. Within one process they are
 * compiled once per distinct set of schemas. Across processes, when
 * `schemaCacheDir` names a directory (the command line passes
 * `KAD_SCHEMA_CACHE`, which the test runner sets; `npm run content:validate`
 * and CI do not, and always compile fresh), the compiled validators are kept
 * there as ajv standalone code, under a name that is a hash of the schema
 * files, the ajv version and the options. A changed schema is a different file
 * name, so a stale cache cannot be read; any trouble reading or writing the
 * cache falls back to compiling.
 */
function loadSchemas(rep: Report): Schemas {
  const schemas: [string, AnySchema][] = [];
  for (const name of SCHEMA_NAMES) {
    const path = `${SCHEMAS}/${name}.schema.json`;
    if (!rep.set.has(path)) {
      rep.fail(path, "", "schema is missing");
      continue;
    }
    const schema = readJson<AnySchema>(rep, path);
    if (schema) schemas.push([name, schema]);
  }
  if (rep.failures.length) return compileSchemas(schemas);
  const require = createRequire(import.meta.url);
  let key: string;
  try {
    key = createHash("sha256")
      .update(JSON.stringify([(require("ajv/package.json") as { version: string }).version, AJV_OPTIONS, schemas]))
      .digest("hex")
      .slice(0, 24);
  } catch {
    return compileSchemas(schemas);
  }
  const held = compiledSchemas.get(key);
  if (held) return held;
  const compiled = compileFresh(schemas, key, rep.schemaCacheDir, require);
  compiledSchemas.set(key, compiled);
  return compiled;
}

/** Compiled schemas by the hash of what they were compiled from, for a process that runs the gate more than once. */
const compiledSchemas = new Map<string, Schemas>();

function compileFresh(schemas: readonly (readonly [string, AnySchema])[], key: string, cacheDir: string | null, require: NodeJS.Require): Schemas {
  if (!cacheDir) return compileSchemas(schemas);
  try {
    const file = join(resolve(cacheDir), `schemas-${key}.cjs`);
    if (!existsSync(file)) {
      const standaloneCode = (require("ajv/dist/standalone") as { default: (ajv: Ajv2020, refs: Record<string, string>) => string }).default;
      const code = standaloneCode(
        compileSchemas(schemas, { code: { source: true, esm: false } }),
        Object.fromEntries(schemas.map(([name]) => [name, name])),
      );
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.${String(process.pid)}.tmp`;
      writeFileSync(tmp, code);
      renameSync(tmp, file); // atomic: parallel test workers may race to write the same file
    }
    const compiled = require(file) as Record<string, ValidateFunction | undefined>;
    return { getSchema: (name) => compiled[name] };
  } catch {
    return compileSchemas(schemas);
  }
}

function validateAgainstSchema(rep: Report, ajv: Schemas, schemaName: SchemaName, path: string, data: unknown): boolean {
  const validate = ajv.getSchema(schemaName);
  if (!validate) throw new Error(`no schema "${schemaName}" was compiled`);
  if (validate(data)) {
    rep.ok(`${path}  schema ${schemaName}`);
    return true;
  }
  // Errors from failed if/then branches are noisy; keep the specific ones and drop
  // the "must match a schema in anyOf/if" summaries that repeat what follows.
  const errors = (validate.errors ?? []).filter((e) => e.keyword !== "if");
  rep.under("schema", () => {
    for (const err of errors) rep.fail(path, err.instancePath, describe(err));
  });
  return false;
}

// ----------------------------------------------------------------------------- cross-file checks

/**
 * The cast voice sheet (docs/voice-cast.md, issue #539): who speaks with which voice. Broken is
 * a failure: a voice that is not one of Gemini's, or two speakers on one voice in a chapter
 * (the narrator counts as in every chapter, so nobody else may have the narrator's voice). Unfinished is not:
 * a speaker the content names who is not on the sheet yet is a warning, since casting is done
 * by a person on the cast page and `npm run voice:cast` adds the newcomers.
 */
function checkVoiceCast(rep: Report, ajv: Schemas): void {
  const castPath = "content/voice/cast.json";
  rep.section("voice cast");
  if (!rep.set.has(castPath)) {
    rep.fail(castPath, "", "the cast voice sheet is missing", "Recorded narration reads it for every line. Run `npm run voice:cast` to build it.");
    return;
  }
  const sheet = readJson<CastSheet>(rep, castPath);
  if (!sheet || !validateAgainstSchema(rep, ajv, "voice-cast", castPath, sheet)) return;
  const file = castPath;
  let ok = true;
  if (sheet.speakers.narrator?.kind !== "narrator") {
    ok = false;
    rep.fail(file, "/speakers/narrator", "the sheet has no narrator", "One narrator voice reads every line no script gives to someone else.");
  }
  // Who is in which chapter comes from the content as it is now, joined to the voices on the sheet:
  // a known speaker who walks into a new chapter must not share a voice there, even before
  // `npm run voice:cast` refreshes the sheet's own chapter lists.
  let drafts: ReturnType<typeof collectCharacters> | null = null;
  try {
    drafts = collectCharacters(sourcesFrom(jsonIn(rep.set, "content/chapters"), jsonIn(rep.set, "content/campaigns"), []));
  } catch (error) {
    // Without the sources the clash check would fall back to the sheet's own, possibly stale,
    // chapter lists: that is the gate quietly checking less, so it fails instead.
    ok = false;
    rep.fail(file, "", `could not read who appears where: ${String((error as Error | null)?.message ?? error)}`, "The cast check reads who appears in each chapter from content/chapters, as `npm run voice:cast` does.");
  }
  const byId = new Map((drafts ?? []).map((d) => [d.id, d]));
  const current: CastSheet = {
    ...sheet,
    speakers: Object.fromEntries(
      Object.entries(sheet.speakers).map(([id, entry]) => {
        const draft = byId.get(id);
        if (draft) return [id, { ...entry, chapters: [...draft.chapters].sort() }];
        // On the sheet but in no chapter any more (retired or renamed): kept on disk for its
        // history, but in no chapter now, so its old voice cannot clash with anybody.
        const speaksEverywhere = entry.kind === "narrator" || entry.kind === "party";
        return [id, drafts === null || speaksEverywhere ? entry : { ...entry, chapters: [] }];
      }),
    ),
  };
  for (const clash of voiceClashes(current)) {
    ok = false;
    rep.fail(file, `/${clash.chapter}`, `${clash.speakers.join(", ")} share the voice ${clash.voice} in ${clash.chapter}`, "Two people in one chapter must sound different, and nobody may sound like the narrator: give one of them another voice on the cast page.");
  }
  const known = new Set(Object.keys(sheet.speakers));
  const missing = (drafts ?? []).filter((d) => !known.has(d.id)).map((d) => d.name);
  if (missing.length) {
    rep.warn(`${file}: ${String(missing.length)} speaker(s) in the content are not on the sheet yet`, `Run \`npm run voice:cast\` to add them: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ", ..." : ""}`);
  }
  if (ok) rep.ok(`${file}  voice cast  (${String(Object.keys(sheet.speakers).length)} speakers, no shared voices in a chapter)`);
}

/**
 * The pronunciation lexicon (#539): how made-up words are said. A word no spoken text uses any
 * more is only a warning; it costs nothing, but it is probably a renamed character.
 */
function checkLexicon(rep: Report, ajv: Schemas): void {
  const lexPath = "content/voice/lexicon.json";
  if (!rep.set.has(lexPath)) return;
  const lexicon = readJson<{ words: Record<string, unknown> }>(rep, lexPath);
  if (!lexicon || !validateAgainstSchema(rep, ajv, "voice-lexicon", lexPath, lexicon)) return;
  const words = Object.keys(lexicon.words);
  if (!words.length) return;
  const corpus = ["content/chapters", "content/campaigns"].flatMap((dir) => rep.set.list(dir).map((f) => rep.set.text(f))).join("\n");
  const unused = words.filter((w) => !new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(corpus));
  if (unused.length) rep.warn(`${lexPath}: ${String(unused.length)} word(s) no content says any more`, unused.join(", "));
}

/**
 * Voice scripts (docs/voice-narration-plan.md section 3): content/voice/scripts/<chapterId>.json
 * cuts authored lines by speaker. A script that would make the audio say something the screen
 * does not, or names a speaker who is not cast, fails here. One whose text has since changed is
 * only reported: that scene plays with the device voice until it is re-cut.
 */
function checkVoiceScripts(rep: Report, ajv: Schemas, chaptersById: ReadonlyMap<string, Chapter>): void {
  const files = rep.set.list("content/voice/scripts");
  if (!files.length) return;
  rep.section("voice scripts");
  const castPath = "content/voice/cast.json";
  const cast = rep.set.has(castPath) ? readJson<Partial<CastSheet>>(rep, castPath) : null;
  const speakers = new Set(Object.keys(cast?.speakers ?? {}));
  for (const file of files) {
    const script = readJson<Json>(rep, file);
    if (!script || !validateAgainstSchema(rep, ajv, "voice-script", file, script)) continue;
    const chapterId = idOf(file);
    const chapter = chaptersById.get(chapterId);
    if (!chapter) {
      rep.fail(file, "", `no chapter "${chapterId}" for this script`, "A script is named for its chapter.");
      continue;
    }
    const lines = new Map(chapterLines(chapter as unknown as Parameters<typeof chapterLines>[0], { facetsMax: 6 }).map((line) => [line.address, line.text]));
    const report = scriptReport(script, { chapter: chapterId, lines, speakers });
    for (const problem of report.problems) rep.fail(file, problem.at, problem.message);
    for (const address of report.orphaned) rep.warn(`${file}: ${address} names no authored line`, "The text moved or was removed; drop the entry.");
    if (report.stale.length) rep.warn(`${file}: ${String(report.stale.length)} script(s) are stale`, "The text changed since it was cut; those scenes use the device voice until re-cut.");
    if (!report.problems.length) rep.ok(`${file}  voice script  (${String(Object.keys(report.state).length)} scene(s))`);
  }
}

/** Rules invariants a schema cannot state: ordering and one-class-per-stat. */
function checkRules(rep: Report, f: string, rules: RulesContent): boolean {
  let ok = true;

  // levelXp[n] is the total XP for level n+2 and maxLevel is length+1 - the
  // convention levelForXp()/maxLevel() in packages/shared/src/rules.ts implement.
  // A leading 0 would hand everyone level 2 for free.
  const [firstXp] = rules.levelXp;
  if (firstXp !== undefined && firstXp <= 0) {
    rep.fail(f, "/levelXp/0", `level 2 must cost more than 0 XP, got ${String(firstXp)}`, "levelXp holds the thresholds *above* level 1; it does not start with a 0.");
    ok = false;
  }
  rules.levelXp.forEach((needs, i) => {
    const before = rules.levelXp[i - 1];
    if (before !== undefined && needs <= before) {
      rep.fail(
        f,
        `/levelXp/${String(i)}`,
        `XP thresholds must increase: level ${String(i + 2)} needs ${String(needs)}, ` +
          `level ${String(i + 1)} already needed ${String(before)}`,
      );
      ok = false;
    }
  });

  // spec §8.1 - the seven appearance tiers, in level order.
  const tiers = TIER_IDS;
  tiers.forEach((tier, i) => {
    const earlier = tiers[i - 1];
    if (earlier !== undefined && rules.tierLevels[tier] <= rules.tierLevels[earlier]) {
      rep.fail(
        f,
        `/tierLevels/${tier}`,
        `tiers must be reached in order: ${tier} at level ${String(rules.tierLevels[tier])} ` +
          `is not after ${earlier} at level ${String(rules.tierLevels[earlier])}`,
      );
      ok = false;
    }
  });
  const maxLevel = rules.levelXp.length + 1;
  if (rules.tierLevels.fledgling !== 1) {
    rep.fail(f, "/tierLevels/fledgling", `every character starts at fledgling, so it must be level 1, got ${String(rules.tierLevels.fledgling)}`);
    ok = false;
  }
  for (const tier of tiers) {
    if (rules.tierLevels[tier] > maxLevel) {
      rep.fail(f, `/tierLevels/${tier}`, `${tier} is at level ${String(rules.tierLevels[tier])}, but levelXp only reaches level ${String(maxLevel)}`);
      ok = false;
    }
  }

  // spec §4.3 - four classes, one per stat. Two classes on one stat leaves a stat
  // with no class and breaks the "one roll type" symmetry the whole design rests on.
  const byStat = new Map<string, string>();
  for (const [id, cls] of Object.entries(rules.classes)) {
    const taken = byStat.get(cls.stat);
    if (taken !== undefined) {
      rep.fail(f, `/classes/${id}/stat`, `stat "${cls.stat}" is already used by class "${taken}"`);
      ok = false;
    }
    byStat.set(cls.stat, id);
  }

  // Icons carry the text (spec §11) - so an empty slug anywhere is a real defect.
  for (const [id, sp] of Object.entries(rules.species)) {
    for (const key of ["worldAbility", "combatAction"] as const) {
      if (!sp[key].icon?.trim()) {
        rep.fail(f, `/species/${id}/${key}/icon`, "icon slug is empty");
        ok = false;
      }
    }
  }
  for (const [id, cls] of Object.entries(rules.classes)) {
    const abilities: [string, { icon?: string }][] = [["signature", cls.signature], ...Object.entries(cls.unlocks)];
    for (const [key, ability] of abilities) {
      if (!ability.icon?.trim()) {
        rep.fail(f, `/classes/${id}/${key}/icon`, "icon slug is empty");
        ok = false;
      }
    }
  }

  // docs/class-mastery.md §6 - deeds. A deed that only another class's move can
  // do would leave the rank unreachable, and Master always includes a story
  // deed (rule 5), on every track, so fights are not the only way to grow.
  const deedOwners: Partial<Record<string, string | null>> = DEED_OWNERS;
  for (const [id, cls] of Object.entries(rules.classes)) {
    for (const [rank, req] of Object.entries(cls.deeds ?? {})) {
      for (const [trackName, track] of Object.entries(req)) {
        for (const deed of Object.keys(track)) {
          const owner = deedOwners[deed];
          if (owner && owner !== id) {
            rep.fail(f, `/classes/${id}/deeds/${rank}/${trackName}/${deed}`, `"${deed}" can only be done by a ${owner}`);
            ok = false;
          }
        }
        if (rank === "master" && !Object.hasOwn(track, "class_story")) {
          rep.fail(f, `/classes/${id}/deeds/master/${trackName}`, "Master includes a story deed (class_story) on every track");
          ok = false;
        }
      }
    }
  }

  if (ok) rep.ok(`${f}  rules invariants  (XP curve, tier order, one class per stat, icons, deeds)`);
  return ok;
}

/**
 * The abilities check, and the reason this file has one at all.
 *
 * `rules.json` names twenty-two combat abilities — four class signatures, twelve
 * level unlocks, six species actions — and the engine looks each one up in
 * `abilities.json` at the moment a phone asks what it may do. A name with no
 * definition is not a crash: `legalActions` skips what it cannot find, on
 * purpose, so a save written against newer content stays playable. Which means
 * the failure mode is silent, and it is the worst kind — a child reads "Bramble
 * Wall: grow a wall of thorns" on her level-6 card, taps it, and nothing
 * happens.
 *
 * So every ability `rules.json` names must be in exactly one of two places:
 * **authored**, or **listed in `$deferred`** with the verb it is waiting on.
 * Never both, never neither. Adding an ability to `rules.json` therefore cannot
 * ship a dead button — it fails the build until somebody has said, in writing,
 * which of the two this is.
 *
 * The check runs the other way too. An authored ability nobody references is
 * either a typo in the id or a leftover, and both are worth a failure while the
 * catalog is still small enough to fix in a minute.
 */
interface AbilitiesFile {
  abilities?: AbilityCatalog;
  /** Abilities rules.json grants that nothing defines yet, each with the verb it is waiting on. */
  $deferred?: Record<string, unknown>;
}

/** An ability as rules.json grants it: the words on the card. */
interface GrantedAbility {
  id: string;
  name: string;
  text: string;
  icon: string;
}

function checkAbilities(rep: Report, f: string, doc: AbilitiesFile, rules: RulesContent, rf: string): boolean {
  let ok = true;

  const authored = doc.abilities ?? {};
  const deferred = doc.$deferred ?? {};

  // Every ability rules.json names, with the pointer that named it and the words
  // the card shows — so a mismatch can be reported against the right file.
  const referenced = new Map<string, { at: string; ability: GrantedAbility }>();
  const refer = (ability: GrantedAbility, at: string): void => {
    const prior = referenced.get(ability.id);
    if (prior) {
      // The same ability granted by two classes would be a balance decision
      // nobody made, and the second grant's name and icon would silently lose.
      rep.fail(rf, at, `ability id "${ability.id}" is already granted at ${prior.at}`);
      ok = false;
      return;
    }
    referenced.set(ability.id, { at, ability });
  };
  for (const [id, cls] of Object.entries(rules.classes ?? {})) {
    refer(cls.signature, `/classes/${id}/signature`);
    for (const [level, ability] of Object.entries(cls.unlocks ?? {})) {
      refer(ability, `/classes/${id}/unlocks/${level}`);
    }
  }
  for (const [id, sp] of Object.entries(rules.species ?? {})) {
    refer(sp.combatAction, `/species/${id}/combatAction`);
  }

  for (const [id, { at, ability }] of referenced) {
    const isAuthored = Object.hasOwn(authored, id);
    const isDeferred = Object.hasOwn(deferred, id);

    if (isAuthored && isDeferred) {
      rep.fail(
        f,
        `/$deferred/${id}`,
        `"${id}" is both authored and deferred`,
        "The engine would use the definition and the deferral note would be a lie about the game. Delete one.",
      );
      ok = false;
      continue;
    }
    if (!isAuthored && !isDeferred) {
      rep.fail(
        f,
        `/abilities/${id}`,
        `rules.json grants "${ability.name}" (${id}) at ${at}, and nothing here defines it`,
        "legalActions skips an ability it cannot look up, so this ships as a card that does nothing when tapped. " +
          "Author it, or add it to $deferred naming the effect verb it needs.",
      );
      ok = false;
      continue;
    }
    if (isDeferred) continue;

    // Authored. The catalog wins at the table (encounter.ts abilityFor), so a
    // disagreement means the Rest screen and the battle screen call the same
    // thing by different names — which is how a child learns not to trust the
    // cards.
    const def = authored[id];
    if (!def) continue;
    if (def.name !== ability.name) {
      rep.fail(f, `/abilities/${id}/name`, `named "${def.name}" here and "${ability.name}" in rules.json at ${at}`);
      ok = false;
    }
    if (def.icon !== ability.icon) {
      rep.fail(f, `/abilities/${id}/icon`, `icon "${def.icon}" here and "${ability.icon}" in rules.json at ${at}`);
      ok = false;
    }
  }

  // An ability that is defined, and legal, and lands on nobody. These are the
  // failures the schema cannot see and no test will notice unless somebody
  // thought to write one, because the engine's answer to all of them is a
  // perfectly well-formed action that changes nothing.
  // Verbs that always land on the actor whatever the spec says (encounter.ts
  // SELF_DIRECTED_VERBS), so they are not evidence of anything about the
  // target rule and have to be taken out of the scope set before any of this
  // reasons about it. growWall acts on tiles; extraMove refunds the actor's
  // own steps.
  const selfDirected = new Set(["moveSelf", "extraMove", "growWall"]);
  for (const [id, def] of Object.entries(authored)) {
    const t = def.target ?? {};
    const effects = (def.effects ?? []).filter((e) => !selfDirected.has(e.effect?.type));
    const scopes = new Set(effects.map((e) => e.to ?? "target"));
    const movesSelf = (def.effects ?? []).some((e) => e.effect?.type === "moveSelf");

    if (scopes.has("area") && t.kind !== "tile") {
      rep.fail(f, `/abilities/${id}/target/kind`, `"${id}" scopes an effect to an area but does not target a tile`, "The area square is anchored on the target tile; without one there is nothing to anchor it to.");
      ok = false;
    }
    if (scopes.has("target") && (t.kind === "none" || (t.kind === "tile" && !t.followUp))) {
      rep.fail(f, `/abilities/${id}/effects`, `"${id}" scopes an effect to its target, and its target is a ${t.kind === "none" ? "nothing" : "tile"}`, "\"target\" means the one figure that was pointed at. On a tile or on nothing it lands on nobody.");
      ok = false;
    }
    // `openTileOnly` defaults to *open* (encounter.ts legalTilesFor), which is
    // right for a leap and wrong for an area attack: a 1x1 square anchored on a
    // tile that is required to be empty can never hold anybody.
    if (scopes.has("area") && (t.area ?? 1) <= 1 && t.openTileOnly !== false) {
      rep.fail(f, `/abilities/${id}/target/openTileOnly`, `"${id}" collects an area of 1 from a tile that must be empty`, "Give it an area, or set openTileOnly to false so it can be aimed at an occupied tile.");
      ok = false;
    }
    // A tile ability that moves the actor and permits an occupied tile is a
    // figure walking into another figure — grid.ts throws, mid-fight.
    if (t.kind === "tile" && t.openTileOnly === false && movesSelf) {
      rep.fail(f, `/abilities/${id}/target/openTileOnly`, `"${id}" moves the actor onto a tile it allows to be occupied`, "Two figures cannot share a tile (grid.ts placeActor throws). Drop openTileOnly: false.");
      ok = false;
    }
    // An effect gated on a state its target rule can never produce. Rally is the
    // legitimate use of `when` — one card, two readings — and it works because
    // its target rule says `state: "any"`.
    for (const [i, spec] of (def.effects ?? []).entries()) {
      if (!spec.when || selfDirected.has(spec.effect?.type)) continue;
      const scope = spec.to ?? "target";
      if (scope !== "target") continue;
      const allowed = t.state ?? "standing";
      if (allowed !== "any" && allowed !== spec.when) {
        rep.fail(f, `/abilities/${id}/effects/${i}/when`, `"${id}" only ever targets the ${allowed}, so a "${spec.when}" effect never fires`, "Widen the target rule to state \"any\", or drop the when.");
        ok = false;
      }
    }
  }

  // spec §7.2 — a species action is once per encounter, and a class ability is
  // not unless its own card says so ("Once per fight." — Starfall, Encore).
  // The card text is the license: the words she reads at a Rest scene and the
  // behaviour on the board must be the same fact, in either direction, and
  // getting it backwards is invisible in a diff and obvious at the table on
  // round two.
  const speciesActions = new Set(
    Object.values(rules.species ?? {}).map((sp) => sp.combatAction.id),
  );
  for (const [id, def] of Object.entries(authored)) {
    if (!referenced.has(id)) {
      rep.fail(
        f,
        `/abilities/${id}`,
        `nothing in rules.json grants "${id}"`,
        "An unreferenced ability is a typo in the id or a leftover; either way no phone can ever offer it.",
      );
      ok = false;
      continue;
    }
    const cardSaysOnce = /once per (fight|encounter)/i.test(referenced.get(id)?.ability?.text ?? "");
    const shouldBeOnce = speciesActions.has(id) || cardSaysOnce;
    if (shouldBeOnce && def.oncePerEncounter !== true) {
      const why = speciesActions.has(id)
        ? "a species action, which spec §7.2 limits to once per encounter"
        : 'a card whose text says "once per fight"';
      rep.fail(f, `/abilities/${id}/oncePerEncounter`, `"${id}" is ${why}, and the catalog does not limit it`);
      ok = false;
    }
    if (!shouldBeOnce && def.oncePerEncounter === true) {
      rep.fail(
        f,
        `/abilities/${id}/oncePerEncounter`,
        `"${id}" is limited to once per encounter, and neither spec §7.2 (species actions) nor its card text says so`,
      );
      ok = false;
    }
  }

  for (const id of Object.keys(deferred)) {
    if (!referenced.has(id)) {
      rep.fail(
        f,
        `/$deferred/${id}`,
        `nothing in rules.json grants "${id}"`,
        "Deferring an ability the game does not promise is a note about nothing. Delete it, or grant it in rules.json.",
      );
      ok = false;
    }
  }

  if (ok) {
    const counts = `${Object.keys(authored).length} authored, ${Object.keys(deferred).length} deferred, ${referenced.size} granted`;
    rep.ok(`${f}  ability catalog  (${counts}; every grant defined or deferred, names match rules.json)`);
  }
  return ok;
}

/**
 * The real entries of a catalog-shaped file, without its `$`-prefixed
 * annotations. Mirrors `itemCatalog()` in packages/shared — items.json is
 * generated (D7) and opens with a `$comment`, and `$` is not a legal item id.
 */
function entries<T>(catalog: Record<string, T> | null | undefined): [string, T][] {
  return Object.entries(catalog ?? {}).filter(([id]) => !id.startsWith("$"));
}

function checkItems(rep: Report, f: string, items: ItemCatalog): boolean {
  let ok = true;
  const real = entries(items);
  for (const [id, item] of real) {
    if (!item.icon?.trim()) {
      rep.fail(f, `/${id}/icon`, "icon slug is empty");
      ok = false;
    }
  }
  const kinds = new Set<string>(real.map(([, i]) => i.kind));
  for (const kind of ["consumable", "trinket", "quest"]) {
    if (!kinds.has(kind)) {
      rep.warn(`${f} has no ${kind} items`, "spec §9.2 defines three kinds; a catalog missing one is probably unfinished.");
    }
  }
  if (ok) rep.ok(`${f}  item catalog  (${String(real.length)} items, icons present)`);
  return ok;
}

/** Every field any member of a union carries, each optional: what a value of the union may or may not have. */
type Wide<U> = { [K in U extends unknown ? keyof U : never]?: U extends unknown ? (K extends keyof U ? U[K] : never) : never };

/** A scene read for a field only some types of scene carry: absent on the rest. */
const wide = (scene: Scene): Wide<Scene> => scene;

/**
 * Every scene id this scene can transition to, with the JSON pointer that
 * named it. Which exits a scene has is the shared `sceneExits`'s to say
 * (packages/shared/src/scene-exits.ts), so the gate walks the graph the
 * engine and `validateChapter` walk.
 */
function outgoing(scene: Scene, sceneId: string): [target: string, at: string][] {
  return sceneExits(scene).map((exit) => [exit.to, `/scenes/${sceneId}${exit.at}/goto`]);
}

/** Every effect in a scene, with its pointer. */
function effectsOf(scene: Scene, sceneId: string): [effect: Effect, at: string][] {
  const out: [Effect, string][] = [];
  const base = `/scenes/${sceneId}`;
  const push = (list: readonly Effect[] | undefined, at: string): void => (list ?? []).forEach((e, i) => out.push([e, `${at}/${String(i)}`]));
  push(scene.onEnter, `${base}/onEnter`);
  for (const exit of sceneExits(scene)) push(exit.effects, `${base}${exit.at}/effects`);
  // A freed captive's effects (#201) land when the fight ends.
  // One captive, or a list of them (#220), and objectives done, the same
  // way — in the place as authored and in every variant of it.
  const environment = wide(scene).environment;
  const places: [place: Omit<EncounterEnvironment, "variants">, at: string][] = environment
    ? [[environment, `${base}/environment`], ...(environment.variants ?? []).map((v, i): [EnvironmentVariant, string] => [v, `${base}/environment/variants/${String(i)}`])]
    : [];
  for (const [place, at] of places) {
    const rescue = place?.rescue;
    if (Array.isArray(rescue)) rescue.forEach((captive, i) => push(captive?.effects, `${at}/rescue/${String(i)}/effects`));
    else push(rescue?.effects, `${at}/rescue/effects`);
    (place?.objectives ?? []).forEach((o, i) => push(o?.effects, `${at}/objectives/${String(i)}/effects`));
  }
  return out;
}

/**
 * A map's playability, which the schema cannot see.
 *
 * The schema bounds arena sizes and the alphabet at `.`/`#`. What it cannot
 * check is whether the figures can actually stand where the map says: a spawn on
 * a bramble tile throws out of `placeActor` at the instant the fight begins,
 * which is a crash at the table for a mistake plainly visible in the file.
 */
function checkMap(rep: Report, at: string, map: EncounterMap): void {
  const width = map.rows?.[0]?.length;
  if (map.rows?.some((row) => row.length !== width)) rep.fail(at, "/rows", "all rows must have the same width", "A battle map must be rectangular.");
  const seen = new Map<string, string>();
  for (const kind of ["partySpawns", "enemySpawns"] as const) {
    (map[kind] ?? []).forEach((spawn, i) => {
      const where = `/${kind}/${String(i)}`;
      if (map.rows?.[spawn.y]?.[spawn.x] !== ".") {
        rep.fail(at, where, `spawn at (${String(spawn.x)}, ${String(spawn.y)}) stands on a blocked tile`, "Spawns must be on \".\" — the figure is placed there before anyone moves.");
        return;
      }
      // Two figures cannot share a tile (grid.ts). A duplicate only fails once a
      // fight has that many bodies in it, so it would surface on the four-enemy
      // map and not the two-enemy one.
      const key = `${String(spawn.x)},${String(spawn.y)}`;
      const earlier = seen.get(key);
      if (earlier !== undefined) {
        rep.fail(at, where, `spawn at (${String(spawn.x)}, ${String(spawn.y)}) repeats ${earlier}`, "Every spawn point needs its own tile.");
      }
      seen.set(key, where);
    });
  }

  // A board with no way from one side to the other is a fight nobody can reach.
  // Cheap flood fill from the first party spawn over the open tiles.
  const first = map.partySpawns?.[0];
  if (first && map.rows) {
    const open = (x: number, y: number): boolean => map.rows[y]?.[x] === ".";
    const seenTiles = new Set([`${String(first.x)},${String(first.y)}`]);
    const queue = [first];
    for (let tile = queue.pop(); tile !== undefined; tile = queue.pop()) {
      const { x, y } = tile;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          const key = `${String(nx)},${String(ny)}`;
          if ((dx || dy) && open(nx, ny) && !seenTiles.has(key)) {
            seenTiles.add(key);
            queue.push({ x: nx, y: ny });
          }
        }
      }
    }
    (map.enemySpawns ?? []).forEach((spawn, i) => {
      if (!seenTiles.has(`${String(spawn.x)},${String(spawn.y)}`)) {
        rep.fail(at, `/enemySpawns/${String(i)}`, `no route from the party to (${String(spawn.x)}, ${String(spawn.y)})`, "A walled-off enemy can never be reached, and the encounter can never be won.");
      }
    });
  }
}

/** What a chapter is checked against: the rest of the tree, as far as it loaded. */
interface ChapterContext {
  items: ItemCatalog | null;
  rules: RulesContent | null;
  /** The biomes in assets/manifest.json, or null when there is no manifest to ask. */
  biomes: readonly string[] | null;
  /** Biomes with a backdrop and no tile sheet: fine for a chapter with painted scenes and no fight. */
  backgroundOnlyBiomes: readonly string[];
  mapIds: ReadonlySet<string>;
  mapsById: ReadonlyMap<string, EncounterMap>;
  bestiary: Bestiary | null;
  /** Flags the campaign of this chapter carries across the chapter boundary. */
  carried: ReadonlySet<string>;
  fieldGuide: FieldGuide | null;
  world: WorldMap | null;
}

/** A failure against the file being checked: pointer, problem, hint. */
type Fail = (path: string, problem: string, hint?: string | null) => void;

function checkChapter(rep: Report, f: string, chapter: Chapter, context: ChapterContext): boolean {
  const { items, rules, biomes, backgroundOnlyBiomes, mapIds, mapsById, bestiary, carried, fieldGuide, world } = context;
  let ok = true;
  const fail: Fail = (path, problem, hint) => {
    rep.fail(f, path, problem, hint);
    ok = false;
  };

  const expectedId = idOf(f);
  if (chapter.id !== expectedId) {
    fail("/id", `id "${chapter.id}" does not match filename "${expectedId}.json"`, "The loader resolves chapters by filename.");
  }

  const scenes = chapter.scenes;
  const ids = new Set(Object.keys(scenes));

  if (!ids.has(chapter.entry)) {
    fail("/entry", `entry scene "${chapter.entry}" does not exist`);
  }

  // --- D7: chapter-scoped props are projected into content/items.json, so the
  // two have to agree. The generator is what merges them; this is what notices
  // that nobody ran it. Everything below resolves item ids against items.json
  // alone, which would silently pass a prop the catalog has never heard of.
  for (const [id, prop] of entries(chapter.props)) {
    const shipped = items?.[id];
    if (!shipped) {
      fail(
        `/props/${id}`,
        `prop "${id}" is not in content/items.json`,
        "content/items.json is generated from canon and every chapter's props — run `npm run canon:items`.",
      );
    } else if (JSON.stringify(shipped) !== JSON.stringify(prop)) {
      fail(
        `/props/${id}`,
        `prop "${id}" does not match content/items.json`,
        "The catalog is stale, or somebody edited the generated file. Run `npm run canon:items`.",
      );
    }
  }

  for (const [id, retired] of Object.entries(chapter.resumeInteractions ?? {})) {
    const replaced = scenes[id];
    if (!replaced || (replaced.type === "interaction" && canonicalJson(replaced.interaction) === canonicalJson(retired.interaction))) {
      fail(`/resumeInteractions/${id}`, "retired activity needs an existing replacement with different controls or a different scene type");
    }
    for (const [target] of outgoing(retired, id)) {
      if (!ids.has(target)) fail(`/resumeInteractions/${id}`, `saved activity continues to unknown scene "${target}"`);
    }
  }

  // --- every goto names a scene that exists
  const edges = new Map<string, string[]>();
  for (const [id, scene] of Object.entries(scenes)) {
    const outs = outgoing(scene, id);
    for (const [target, at] of outs) {
      if (!ids.has(target)) {
        const near = [...ids].filter((id) => id.startsWith(target.slice(0, 4)));
        fail(at, `goto "${target}" is not a scene in this chapter`, near.length ? `did you mean: ${near.join(", ")}?` : null);
      }
    }
    edges.set(id, outs.filter(([t]) => ids.has(t)).map(([t]) => t));
  }

  // --- every scene is reachable from entry (the shared walk, over the same exits)
  const seen = reachableScenes(chapter);
  for (const id of ids) {
    if (!seen.has(id)) {
      fail(`/scenes/${id}`, "scene is unreachable from entry", "An orphan scene is either a typo in a goto or content nobody will ever see.");
    }
  }

  // --- no dead ends: an ending must be reachable from every scene.
  // A scene with no outgoing edges IS the ending (the Chapter type has no terminal
  // marker, so an empty `choices` array is the only way to say "the chapter stops
  // here" - see content/README.md). Getting stuck in a loop with no way out is the
  // failure this catches.
  const endings = [...ids].filter((id) => (edges.get(id) ?? []).length === 0);
  if (endings.length === 0) {
    fail("/scenes", "chapter has no ending - every scene leads to another scene", "End on a rest scene with an empty `choices` array (spec §6.1).");
  } else {
    const canFinish = new Set(endings);
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, outs] of edges) {
        if (canFinish.has(id)) continue;
        if (outs.some((t) => canFinish.has(t))) {
          canFinish.add(id);
          changed = true;
        }
      }
    }
    for (const id of ids) {
      if (!canFinish.has(id)) {
        fail(`/scenes/${id}`, "dead end - no path from this scene reaches the end of the chapter");
      }
    }
    for (const id of endings) {
      const type = scenes[id]?.type;
      if (type === "check" || type === "encounter") {
        fail(`/scenes/${id}`, `a ${type} scene cannot be an ending - both of its branches must go somewhere`);
      }
    }
  }

  // spec §8.2 - the ending scene declares whether the chapter succeeded, and a
  // chapter may have several endings. `outcome` anywhere else is read by nothing:
  // play carries straight on past that scene, so an author who wrote it there
  // meant it to halve the award and would silently get the full one.
  const isEnding = new Set(endings);
  for (const [id, scene] of Object.entries(scenes)) {
    const { outcome, endsCampaign } = wide(scene);
    if (outcome !== undefined && !isEnding.has(id)) {
      fail(
        `/scenes/${id}/outcome`,
        `outcome "${outcome}" on a scene that is not an ending - the chapter does not stop here, so nothing reads it`,
        "Only a scene with an empty `choices` array ends the chapter (spec §8.2).",
      );
    }
    // Same reason: only an ending can finish the campaign early.
    if (endsCampaign !== undefined && !isEnding.has(id)) {
      fail(
        `/scenes/${id}/endsCampaign`,
        "endsCampaign on a scene that is not an ending - the chapter does not stop here, so the campaign cannot either",
        "Only a scene with an empty `choices` array ends the chapter.",
      );
    }
  }

  // --- every itemId exists in the catalog, and is used as the right kind
  const speciesIds = new Set(Object.keys(rules?.species ?? {}));
  const classIds = new Set(Object.keys(rules?.classes ?? {}));

  // --- class places (#311, docs/class-mastery.md §2-§3). The schema already
  // keeps `classPlace` off every other scene type; these are the rules it
  // cannot say. A switch the table can never reach, or one Gemfall's pin
  // forbids, fails here and never at the table.
  for (const [id, scene] of Object.entries(scenes)) {
    const classPlace = wide(scene).classPlace;
    if (classPlace === undefined) continue;
    const at = `/scenes/${id}/classPlace`;
    if (scene.type !== "story" && scene.type !== "choice_point") {
      fail(at, `a ${scene.type} scene cannot be a class place`, "Put classPlace on the story or choice_point scene that is the room.");
    }
    if (!classIds.has(classPlace)) {
      fail(at, `"${classPlace}" is not a class in content/rules.json`, `known classes: ${[...classIds].join(", ")}`);
    }
    if (isEnding.has(id)) {
      fail(at, "a class place cannot end the chapter - nobody would get to answer before it closed", "Give the room a way on.");
    }
    if (chapter.campaignId === "gemfall") {
      fail(at, "Gemfall has no class places (docs/class-mastery.md §2) - it is pinned, and its only class change is the Exchange stall");
    }
  }
  const flagsSet = new Set<string>();
  const flagsRequired: [flag: string, at: string][] = [];
  // A resumed activity may have set a legacy flag consumed by its ending.
  for (const [id, retired] of Object.entries(chapter.resumeInteractions ?? {})) {
    for (const [effect] of effectsOf(retired, id)) {
      if (effect.type === "setFlag" && (effect.value ?? true) === true) flagsSet.add(effect.flag);
    }
  }

  for (const [id, scene] of Object.entries(scenes)) {
    for (const [effect, at] of effectsOf(scene, id)) {
      // Only a flag some effect can set *true* counts as settable. `setFlag`
      // carries an optional `value`, and both the choice gate and
      // `awardObjectives` test for true — so a flag whose only effect sets it
      // false is, for every consumer, a flag nothing ever sets.
      if (effect.type === "setFlag" && (effect.value ?? true) === true) flagsSet.add(effect.flag);
      if (!("itemId" in effect) || !effect.itemId) continue;
      if (effect.type === "takeItem") {
        for (const id of Array.isArray(effect.itemId) ? effect.itemId : [effect.itemId]) {
          if (!items?.[id]) fail(`${at}/itemId`, `item "${id}" is not in content/items.json`);
        }
        continue;
      }
      const item = items?.[effect.itemId];
      if (!item) {
        fail(`${at}/itemId`, `item "${effect.itemId}" is not in content/items.json`);
        continue;
      }
      if (effect.type === "grantQuestItem" && item.kind !== "quest") {
        fail(`${at}/itemId`, `"${effect.itemId}" is a ${item.kind}, so it must be granted with grantItem, not grantQuestItem`);
      }
      if (effect.type === "grantItem" && item.kind === "quest") {
        fail(`${at}/itemId`, `"${effect.itemId}" is a quest item - use grantQuestItem so it stays outside the six slots (spec §9.2)`);
      }
    }

    // Requirements *hide* a choice rather than greying it out (architecture §5),
    // so a scene where every choice is gated shows some parties nothing to tap.
    // The rule is validateChapter()'s DEAD_END, and `isGated` is its test
    // (packages/shared/src/chapter-graph.ts): a `when` counts as a gate too.
    const choices = wide(scene).choices ?? [];
    // No class is ever mandatory (#228): a scene whose every choice needs a
    // class is validateChapter()'s CLASS_GATED_ONLY_EXIT, the same failure
    // named for its fix; mixed with other gates it is the plain one below.
    if (choices.length > 0 && choices.every((c) => c.requiresClass !== undefined)) {
      fail(
        `/scenes/${id}/choices`,
        "every choice is class-gated (CLASS_GATED_ONLY_EXIT) - a party with none of those classes sees nothing to tap",
        "No class is ever mandatory: add a choice no class is needed for.",
      );
    } else if (choices.length > 0 && choices.every(isGated)) {
      fail(`/scenes/${id}/choices`, "every choice is gated - a party matching none of the requirements sees nothing to tap");
    }

    const choiceIds = new Set<string>();
    choices.forEach((choice, i) => {
      const at = `/scenes/${id}/choices/${i}`;

      // The client keys on choice ids and the server matches intents against
      // them, so a duplicate inside one scene is ambiguous.
      if (choiceIds.has(choice.id)) fail(`${at}/id`, `duplicate choice id "${choice.id}" in this scene`);
      choiceIds.add(choice.id);

      if (!choice.icon?.trim()) fail(`${at}/icon`, "icon slug is empty - no interactive element ships without an icon (spec §11)");

      // A choice that takes an item or spends coins is offered only to a party
      // that has them, or the story narrates a gift nobody gave.
      for (const problem of unbackedCosts(choice)) {
        fail(`${at}`, `choice "${choice.id}" ${problem}`, "hidden, never greyed: gate the choice so a party without it never sees it");
      }

      if (choice.requiresItem && !items?.[choice.requiresItem]) {
        fail(`${at}/requiresItem`, `item "${choice.requiresItem}" is not in content/items.json`);
      }
      if (choice.requiresFlag) flagsRequired.push([choice.requiresFlag, `${at}/requiresFlag`]);

      const req = choice.requiresSpecies;
      if (req) {
        for (const sp of Array.isArray(req) ? req : [req]) {
          if (!speciesIds.has(sp)) {
            fail(`${at}/requiresSpecies`, `"${sp}" is not a species in content/rules.json`, `known species: ${[...speciesIds].join(", ")}`);
          }
        }
      }

      const reqClass = choice.requiresClass;
      if (reqClass) {
        for (const cl of Array.isArray(reqClass) ? reqClass : [reqClass]) {
          if (!classIds.has(cl)) {
            fail(`${at}/requiresClass`, `"${cl}" is not a class in content/rules.json`, `known classes: ${[...classIds].join(", ")}`);
          }
        }
      }
    });

    // spec §4.1 - three target numbers and no others, so a kid learns one scale.
    // A warning, not a failure: an author may deliberately want an in-between TN.
    if (scene.type === "check" && rules && !Object.values(rules.difficultyTn).includes(scene.tn)) {
      rep.warn(
        `${f} /scenes/${id}/tn is ${scene.tn}`,
        `spec §4.1 has three difficulties: ${Object.entries(rules.difficultyTn).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
      );
    }

    // spec §7.1 - 3 players vs 2-4 enemies, never more.
    if (scene.type === "encounter") {
      /*
       * Every monster is a canon creature, and its numbers come from there.
       *
       * `creature` is the join to canon/creatures.yaml (docs/canon-contract.md
       * D9); content/bestiary.json is the generated projection of it, and the
       * content loader fills each enemy from it at load time
       * (`resolveEnemy` in packages/shared/src/bestiary.ts).
       *
       * The chapter used to keep its own copy of the five stats with this
       * check policing the copy. Canon is the source of truth, and a second
       * copy a build has to police is not a source — so the copy is gone, and
       * what is checked now is the opposite thing: that nobody has *restated*
       * a number canon already supplies. An override is fine and deliberate; a
       * duplicate is the drift risk coming back.
       */
      const STATS = ["hp", "guard", "quick", "steps", "attack"] as const;
      let total = 0;
      // As authored: everything canon can supply is optional until the loader fills it.
      for (const enemy of scene.enemies as AuthoredEnemySpec[]) {
        const where = `/scenes/${id}/enemies/${enemy.id}`;
        // A numbing sting (#227) is checked with the same arithmetic the fight
        // uses, so a number the engine would clamp is a build failure instead.
        for (const key of ["onHit", "retaliation"] as const) {
          if (enemy[key] === undefined) continue;
          for (const problem of slowBlockProblems(enemy[key], key === "retaliation")) fail(`${where}/${key}${problem.path}`, problem.problem);
        }
        const entry = enemy.creature ? bestiary?.creatures?.[enemy.creature] : null;

        if (!enemy.creature) {
          rep.warn(
            `${f} ${where} has no \`creature\``,
            "Name the canon creature it is one of, so its stats come from canon instead of being written twice.",
          );
          total += enemy.count ?? 1;
          continue;
        }
        if (!entry) {
          fail(
            `${where}/creature`,
            `"${enemy.creature}" is not in content/bestiary.json`,
            bestiary
              ? "Give the creature an `encounter` block in canon/creatures.yaml, then `npm run canon:bestiary`."
              : "content/bestiary.json is missing — run `npm run canon:bestiary`.",
          );
          continue;
        }

        total += enemy.count ?? entry.usualCount ?? 1;

        for (const stat of [...STATS, "count", "art"] as const) {
          if (enemy[stat] === undefined) continue;
          const canonValue = stat === "count" ? entry.usualCount : entry[stat];
          if (enemy[stat] === canonValue) {
            fail(
              `${where}/${stat}`,
              `${stat} restates canon's own ${JSON.stringify(canonValue)}`,
              `Delete it — the loader fills it from content/bestiary.json. Keep it only to *override*, which this does not.`,
            );
          }
        }
      }
      if (total < 2 || total > 4) {
        fail(`/scenes/${id}/enemies`, `${total} enemies - encounters are 2 to 4, never more (spec §7.1)`);
      }

      // The board this fight happens on. Without it the encounter has nowhere to
      // put anybody, and the failure lands mid-chapter at the table rather than
      // here — so the map is a build-time reference like an itemId, not a path.
      if (mapIds && !mapIds.has(scene.map)) {
        fail(
          `/scenes/${id}/map`,
          `map "${scene.map}" is not in content/maps/`,
          mapIds.size ? `maps available: ${[...mapIds].sort().join(", ")}` : "content/maps/ is empty",
        );
      }

      // The place fighting back (#201): what the schema cannot say about an
      // `environment` — tiles on open ground of *this* map, off the spawns,
      // reachable; windows that can happen before the clock ends the fight;
      // exactly the extra branches it can end in (onEscape, onTimeout).
      for (const problem of checkEncounterEnvironment(scene, mapsById?.get(scene.map) ?? null)) {
        fail(
          `/scenes/${id}${problem.path}`,
          problem.problem,
          "See docs/campaigns/graph-campaigns.md, \"Environmental combat (#201)\".",
        );
      }
    }
  }

  // --- #160: conditions, variants and tokens. A malformed `when` fails here,
  // at the build, rather than at the table.
  for (const problem of lintChapterText(chapter)) fail(problem.path, problem.problem, problem.hint);
  // Coins a scene charges on arrival (onEnter, or any check/fight outcome) are
  // a cost of every way in, so they need the same purse gate as a choice's own.
  for (const problem of unbackedSceneCharges(chapter)) {
    fail(problem.path, problem.problem, "gate each choice into it on when.coins.min, and reach it only through choices");
  }
  for (const { path, when } of conditionRefs(chapter)) {
    for (const key of ["flag", "notFlag"] as const) {
      const flag = when[key];
      if (flag) flagsRequired.push([flag, `${path}/${key}`]);
    }
    for (const key of ["item", "notItem"] as const) {
      const item = when[key];
      if (item && !items?.[item]) fail(`${path}/${key}`, `item "${item}" is not in content/items.json`);
    }
    const of = when.count?.of;
    if (of !== undefined) {
      const catalog = Object.keys(items ?? {});
      if (Array.isArray(of)) {
        for (const id of of) {
          if (!items?.[id]) fail(`${path}/count/of`, `item "${id}" is not in content/items.json`);
        }
      } else if (of.endsWith("*")) {
        if (!catalog.some((id) => id.startsWith(of.slice(0, -1)))) {
          fail(`${path}/count/of`, `prefix "${of}" matches no item in content/items.json`);
        }
      } else if (!items?.[of]) {
        fail(`${path}/count/of`, `item "${of}" is not in content/items.json`);
      }
    }
  }

  // A choice gated on a flag nothing ever sets is invisible forever. Almost always a typo.
  // The exception is a flag the chapter's campaign carries across the chapter
  // boundary (`routeSets`): those arrive seeded from the campaign attempt, so a
  // later chapter reading what an earlier one decided is the whole point.
  for (const [flag, at] of flagsRequired) {
    if (!flagsSet.has(flag) && !carried.has(flag)) {
      fail(at, `flag "${flag}" is never set to true by any effect in this chapter`, flagsSet.size ? `flags set here: ${[...flagsSet].join(", ")}` : "no setFlag effects in this chapter at all");
    }
  }

  // --- bonus objectives (spec §8.2)
  const objectives = chapter.objectives ?? [];
  const objectiveIds = new Set<string>();
  let bonusTotal = 0;

  objectives.forEach((objective, i) => {
    const at = `/objectives/${i}`;

    // The completion screen keys on the id and RunState.bonuses records it, so
    // two objectives with one id are indistinguishable in the itemised list.
    if (objectiveIds.has(objective.id)) fail(`${at}/id`, `duplicate objective id "${objective.id}" in this chapter`);
    objectiveIds.add(objective.id);

    // An objective watches a flag; it never sets one. Pointed at a flag nothing
    // sets, it can never be earned - the party is offered a bonus the chapter
    // has no way to pay. Almost always a typo, exactly like a gated choice.
    if (!flagsSet.has(objective.flag)) {
      fail(
        `${at}/flag`,
        `flag "${objective.flag}" is never set to true by any effect in this chapter, so this objective can never be earned`,
        flagsSet.size ? `flags set here: ${[...flagsSet].join(", ")}` : "no setFlag effects in this chapter at all",
      );
    }

    // A chance (chapter-trail.ts): revealed where the story mentions it, asked as its hint.
    const reveal = chanceRevealScenes(objective);
    if ((objective.reveal === undefined) !== (objective.hint === undefined)) {
      fail(at, `objective "${objective.id}" needs both \`reveal\` and \`hint\`, or neither`, "The hint is what the screen asks once the reveal scene has mentioned it.");
    }
    for (const id of reveal) {
      if (!scenes[id]) fail(`${at}/reveal`, `reveal scene "${id}" is not a scene in this chapter`);
      else if (!scenesThatCanStillSet(chapter, objective.flag).has(id)) {
        fail(`${at}/reveal`, `reveal scene "${id}" comes after every way to set "${objective.flag}"`, "Reveal a chance where the party can still take it, so it is never shown already missed.");
      } else if (!scenesThatCanStillSet(chapter, objective.flag, "everyone").has(id)) {
        fail(
          `${at}/reveal`,
          `from reveal scene "${id}", only a gated choice (species, class, flag, item or \`when\`) leads to setting "${objective.flag}"`,
          "A revealed chance is on every table's screen, so every party needs an ungated way to it. Add one, or leave the objective unrevealed as a surprise.",
        );
      }
    }
    if (objective.hint !== undefined && /—/.test(objective.hint)) fail(`${at}/hint`, "the hint has an em dash");

    bonusTotal += objective.xp;
  });

  // spec §8.2 - bonuses are capped at 25% of xpAward, and the cap is on the
  // total rather than on each one: four objectives paying a quarter each would
  // pay the whole award twice over. The cap is what keeps "Sworn ends campaign 1"
  // (§8.1) a promise rather than an average. The engine clamps to the same
  // ceiling at the table; this is the half that fails the build instead.
  const bonusCap = Math.floor(chapter.xpAward * 0.25);
  if (bonusTotal > bonusCap) {
    fail(
      "/objectives",
      `bonus objectives total ${bonusTotal} XP, over the 25% cap of ${bonusCap} for an xpAward of ${chapter.xpAward}`,
      "The engine clamps the overflow to nothing at the table, so the last objectives would pay 0 (spec §8.2).",
    );
  }

  // --- the chapter's goal (#356): on screen the whole chapter, ticking as flags set
  const goal = chapter.goal;
  const entryScene = scenes[chapter.entry];
  const onlyAnEnding = !entryScene || sceneExits(entryScene).length === 0;
  if (!goal) {
    // A chapter that is nothing but its ending (a preview's pause) has nothing to aim at.
    if (!onlyAnEnding) {
      fail("/goal", "chapter has no goal", "Every chapter states its goal, visible from scene 1: one sentence and two to four steps (content/README.md, \"The chapter's goal\").");
    }
  } else {
    const stepIds = new Set<string>();
    const effectsOfChapter = Object.entries(scenes).flatMap(([id, scene]) => effectsOf(scene, id));
    goal.steps.forEach((step, i) => {
      const at = `/goal/steps/${i}`;
      if (stepIds.has(step.id)) fail(`${at}/id`, `duplicate goal step id "${step.id}" in this chapter`);
      stepIds.add(step.id);
      if ((step.flag === undefined) === (step.item === undefined)) {
        fail(at, `step "${step.id}" must watch a flag or an item, and not both`);
      }
      if (step.item !== undefined) {
        // One of this chapter's own props, so it cannot arrive already held from an earlier chapter.
        if (!Object.hasOwn(chapter.props ?? {}, step.item)) {
          fail(`${at}/item`, `item "${step.item}" is not one of this chapter's props`, "A step watches an item only this chapter hands over; anything else could arrive already held.");
        } else if (!effectsOfChapter.some(([e]) => e.type === "grantQuestItem" && e.itemId === step.item)) {
          fail(`${at}/item`, `item "${step.item}" is never handed over with grantQuestItem in this chapter, so this step can never tick`);
        }
      }
      // A done label per way names the step's own flags, and only an item step's is a single string.
      if (step.doneLabel !== undefined && typeof step.doneLabel !== "string") {
        for (const key of Object.keys(step.doneLabel)) {
          if (!goalStepFlags(step).includes(key)) fail(`${at}/doneLabel/${key}`, `"${key}" is not one of step "${step.id}"'s flags`);
        }
      }
      for (const flag of goalStepFlags(step)) {
        // Watched, never set, exactly like an objective: a step nothing ticks sits empty all evening.
        if (!flagsSet.has(flag)) {
          fail(
            `${at}/flag`,
            `flag "${flag}" is never set to true by any effect in this chapter, so this step can never tick`,
            flagsSet.size ? `flags set here: ${[...flagsSet].join(", ")}` : "no setFlag effects in this chapter at all",
          );
        }
        // A route-set member can arrive already set, and the step would tick before anybody did anything.
        if (carried.has(flag)) {
          fail(`${at}/flag`, `flag "${flag}" is a route-set member, which can cross from an earlier chapter`, "Point the step at a flag only this chapter sets, on the scene where the thing happens.");
        }
      }
    });
    const doneWords = goal.steps.flatMap((s) => (s.doneLabel === undefined ? [] : typeof s.doneLabel === "string" ? [s.doneLabel] : Object.values(s.doneLabel)));
    if (/—/.test(`${goal.text} ${goal.steps.map((s) => s.label).join(" ")} ${doneWords.join(" ")}`)) {
      fail("/goal", "the goal has an em dash", "Read aloud to an eight-year-old: a full stop or a comma instead.");
    }
    if ((goal.text.match(/[.!?](\s|$)/g) ?? []).length > 1) {
      fail("/goal/text", "the goal is more than one sentence", "One sentence; the steps say the rest.");
    }
    // Every road to a success ending ticks every step that is not optional (the spine).
    for (const { stepId, ending } of stepsOffTheSpine(chapter)) {
      const i = goal.steps.findIndex((s) => s.id === stepId);
      fail(
        `/goal/steps/${i}`,
        `step "${stepId}" is not on the spine: some path reaches the success ending "${ending}" without setting its flag`,
        "Set the flag (or hand over the item) on a scene every path walks, or on each road's own scene, or mark the step `optional`.",
      );
    }
  }

  if (biomes && !biomes.includes(chapter.biome) && !(backgroundOnlyBiomes.includes(chapter.biome) && Object.values(scenes).every((scene) => scene.type !== "encounter" && typeof scene.art === "string"))) {
    fail("/biome", `biome "${chapter.biome}" is not in assets/manifest.json`, `known biomes: ${biomes.join(", ")}`);
  }

  // Music overrides (#226): a chapter or scene may name a MUSIC_SPECS track in place of its biome's.
  const checkMusic = (path: string, track: string | undefined): void => {
    if (track !== undefined && !Object.hasOwn(MUSIC_SPECS, track)) {
      fail(path, `music "${track}" is not a MUSIC_SPECS track`, `known tracks: ${Object.keys(MUSIC_SPECS).join(", ")}`);
    }
  };
  checkMusic("/music", chapter.music);
  for (const [sceneId, appearance] of Object.entries(chapter.presentation?.interactions ?? {})) {
    const at = `/presentation/interactions/${sceneId}`;
    const scene = scenes[sceneId];
    if (!scene || scene.type !== "interaction") {
      fail(at, `does not name an interaction scene`, "Use an existing interaction scene id from this chapter.");
      continue;
    }
    for (const [index, prop] of (appearance.props ?? []).entries()) {
      if (!rep.storyPropIds.has(prop)) {
        fail(`${at}/props/${index}`, `unknown story prop id "${prop}"`, "Use an id from assets/manifest.json storyProps.ids.");
      } else if (!repoAssetExists(`story-props/${prop}.webp`)) {
        fail(`${at}/props/${index}`, `story prop "${prop}" has no image asset`, `Expected assets/story-props/${prop}.webp.`);
      }
    }
    for (const [option, prop] of Object.entries(appearance.optionProps ?? {})) {
      if (scene.interaction.kind !== "play" || !scene.interaction.options.some(o => o.id === option)) {
        fail(`${at}/optionProps/${option}`, "does not name a free-play option", "Use an option id from this scene.");
      }
      if (!rep.storyPropIds.has(prop) || !repoAssetExists(`story-props/${prop}.webp`)) {
        fail(`${at}/optionProps/${option}`, `unknown or missing story prop "${prop}"`, "Use a registered story prop with an image asset.");
      }
    }
    if (appearance.coverIcons !== undefined) {
      if (scene.interaction.kind !== "tracking") {
        fail(`${at}/coverIcons`, "coverIcons are only valid on tracking scenes", "Attach tracking cover art to a tracking interaction.");
      } else if (appearance.coverIcons.length !== scene.interaction.covers.length) {
        fail(`${at}/coverIcons`, `has ${appearance.coverIcons.length} icons for ${scene.interaction.covers.length} covers`, "Provide one registered story prop per cover, in the same order.");
      }
      appearance.coverIcons.forEach((icon, index) => {
        if (!rep.storyPropIds.has(icon)) {
          fail(`${at}/coverIcons/${index}`, `unknown story prop id "${icon}"`, "Use an id from assets/manifest.json storyProps.ids.");
        } else if (!repoAssetExists(`story-props/${icon}.webp`)) {
          fail(`${at}/coverIcons/${index}`, `story prop "${icon}" has no image asset`, `Expected assets/story-props/${icon}.webp.`);
        }
      });
    }
  }
  for (const [sceneId, scene] of Object.entries(scenes)) {
    checkMusic(`/scenes/${sceneId}/music`, scene.music);
    if (scene.type !== "interaction") continue;
    const spec = scene.interaction;
    const at = `/scenes/${sceneId}/interaction`;
    for (const [index, option] of ("options" in spec ? (spec.options ?? []) : []).entries()) {
      if (!rep.interactionIconIds.has(option.icon)) fail(`${at}/options/${index}/icon`, `unknown icon id "${option.icon}"`, "Use a registered painted icon or built-in Icon name.");
    }
  }

  // Field Guide tags (#103): `discovers` must name real entries, once each; and
  // so must everything the shared rules would reveal implicitly, so the
  // validator and the server cannot disagree about what a scene discovers.
  if (fieldGuide?.entries) {
    const known = fieldGuide.entries;
    for (const id of chapterStartDiscoveries(chapter, world)) {
      if (!known[id]) {
        fail("/biome", `chapter "${chapter.id}": biome "${chapter.biome}" resolves to "${id}", which is not in content/field-guide.json`, "Run `npm run canon:field-guide` after `npm run canon:world`.");
      }
    }
    for (const [sceneId, scene] of Object.entries(scenes)) {
      const seen = new Set<string>();
      for (const [i, id] of (scene.discovers ?? []).entries()) {
        const at = `/scenes/${sceneId}/discovers/${i}`;
        if (!known[id]) {
          fail(at, `chapter "${chapter.id}", scene "${sceneId}": discovers "${id}", which is not an entry of content/field-guide.json`, "Use a canon id such as creature.embermoth; the valid ids are the keys of `entries`.");
        } else if (seen.has(id)) {
          fail(at, `chapter "${chapter.id}", scene "${sceneId}": discovers "${id}" more than once`, "Each id may appear once per scene.");
        }
        seen.add(id);
      }
      for (const id of sceneDiscoveries(scene, bestiary)) {
        if (!known[id]) {
          fail(`/scenes/${sceneId}`, `chapter "${chapter.id}", scene "${sceneId}": reveals "${id}", which is not in content/field-guide.json`, "Run `npm run canon:field-guide`.");
        }
      }
    }
  }

  // Cast (CastMember in chapter.ts): every figure is a file the shared screen
  // can draw. A typo here would leave an empty space opposite the party where
  // the selkie was meant to be, and nothing at runtime would say why.
  for (const [sceneId, scene] of Object.entries(scenes)) {
    const seen = new Set<string>();
    for (const [i, member] of (wide(scene).cast ?? []).entries()) {
      const at = `/scenes/${sceneId}/cast/${i}`;
      const file = castFigureFile(member.figure);
      if (!file || !repoAssetExists(file)) {
        fail(
          `${at}/figure`,
          `chapter "${chapter.id}", scene "${sceneId}": cast figure "${member.figure}" has no art`,
          `Expected ${file ? `assets/${file}` : "entities/<id>, characters/<species> or cast/<id>"}. Use an existing figure (ls assets/entities) or commission one (docs/briefs/story-cast-art.md).`,
        );
      }
      const key = `${member.figure}|${member.name ?? ""}`;
      if (seen.has(key)) fail(at, `chapter "${chapter.id}", scene "${sceneId}": the same cast member twice`, "Name each figure once; two of a kind need two names, or one entry with a count.");
      seen.add(key);
    }
  }

  if (ok) {
    const bonusNote = objectives.length ? `, ${objectives.length} objective(s) within the ${bonusCap} XP cap` : "";
    rep.ok(`${f}  graph  (${ids.size} scenes, ${endings.length} ending${endings.length === 1 ? "" : "s"}${bonusNote}, all reachable, all goto/itemId resolve)`);
  }
  return ok;
}

/** `entities/selkie` → its assembled.png, as a path under this checkout's assets/. */
function castFigureFile(figure: string | undefined): string | null {
  const match = /^(entities|characters|cast)\/([a-z0-9]+(?:[_-][a-z0-9]+)*)$/.exec(figure ?? "");
  if (!match) return null;
  const kind = match[1] ?? "";
  const id = match[2] ?? "";
  if (kind === "characters") return `characters/${id}/fledgling/assembled.png`;
  return `${kind}/${id}/assembled.png`;
}

/**
 * "Last time..." (#357, Campaign.lastTime): a campaign that carries flags between chapters has
 * a line for every one of them, so no road a party took reaches the next chapter unspoken, and
 * nothing else, so a renamed flag cannot leave a line nobody ever hears. A line that names a
 * great stone reads the inventory (the facet rule): a plain line may not name one, and a
 * `holding` line names a stone the catalog has. Returns [path, problem, hint] triples.
 */
function lastTimeProblems(campaign: Campaign, items: ItemCatalog | null): [path: string, problem: string, hint?: string][] {
  const out: [path: string, problem: string, hint?: string][] = [];
  const members = Object.values(campaign.routeSets ?? {}).flat();
  const lastTime = campaign.lastTime;
  if (!lastTime) {
    if (members.length > 0) {
      out.push(["/lastTime", "a campaign with routeSets needs lastTime, one line for each member", "See Campaign.lastTime in packages/shared/src/types/chapter.ts."]);
    }
    return out;
  }
  const lines = lastTime.lines ?? {};
  for (const flag of members) {
    if (!(flag in lines)) out.push(["/lastTime/lines", `no "Last time" line for "${flag}"`, "Every route-set member gets one authored line."]);
  }
  for (const flag of Object.keys(lines)) {
    if (!members.includes(flag)) out.push([`/lastTime/lines/${flag}`, `"${flag}" is not a member of any routeSets entry, so no party ever carries it`, "Remove the line or fix the flag's name."]);
  }
  const facets = Object.entries(items ?? {})
    .filter(([id]) => id.startsWith("facet_"))
    .map(([id, item]) => ({ id, name: String(item?.name ?? "").replace(/^the\s+/i, "").toLowerCase() }))
    .filter((facet) => facet.name !== "");
  const named = (text: string): string | null => {
    const lower = text.toLowerCase();
    if (/\bgreat stones?\b/.test(lower)) return "a great stone";
    return facets.find((facet) => lower.includes(facet.name))?.name ?? null;
  };
  const check = (path: string, text: string): void => {
    const stone = named(text);
    if (stone) out.push([path, `names ${stone} without reading the inventory`, "Use { holding, text, otherwise } so a party without the stone hears its own words."]);
  };
  check("/lastTime/opener", lastTime.opener ?? "");
  for (const [flag, line] of Object.entries(lines)) {
    const at = `/lastTime/lines/${flag}`;
    if (typeof line === "string") {
      check(at, line);
      continue;
    }
    if (items && !(line.holding in items)) out.push([`${at}/holding`, `"${line.holding}" is not in the item catalog`]);
    check(`${at}/otherwise`, line.otherwise);
  }
  return out;
}

const PROOF_COMMENT =
  "GENERATED by `npm run content:validate` (tools/content/validate.mjs). Do not edit and do not commit: this folder is ignored, and the tests, the build, setup and the dev server each refresh it when it is stale (tools/content/graph-proofs.ts). The route search's clean walk of this campaign; the server trusts it while the fingerprint matches (packages/shared/src/graph-proof.ts).";

function checkCampaign(
  rep: Report,
  f: string,
  campaign: Campaign,
  chaptersById: ReadonlyMap<string, Chapter>,
  brokenChapterIds: ReadonlySet<string>,
  items: ItemCatalog | null = null,
  classIds: readonly string[] | null = null,
): boolean {
  let ok = true;
  const fail: Fail = (path, problem, hint) => {
    rep.fail(f, path, problem, hint);
    ok = false;
  };

  const expectedId = idOf(f);
  if (campaign.id !== expectedId) {
    fail("/id", `id "${campaign.id}" does not match filename "${expectedId}.json"`);
  }

  /** Every listed chapter that exists, grouped by the beat it is. */
  const beats = new Map<number, Chapter[]>();
  campaign.chapters.forEach((id, i) => {
    const chapter = chaptersById.get(id);
    if (!chapter) {
      // Distinguish "you typed the id wrong" from "that chapter is already failing above".
      const problem = brokenChapterIds.has(id)
        ? `chapter "${id}" did not validate - fix the errors reported against it above`
        : `chapter "${id}" has no file at content/chapters/${id}.json`;
      fail(`/chapters/${i}`, problem);
      return;
    }
    if (chapter.campaignId !== campaign.id) {
      fail(`/chapters/${i}`, `chapter "${id}" belongs to campaign "${chapter.campaignId}"`);
    }
    const members = beats.get(chapter.index) ?? [];
    members.push(chapter);
    beats.set(chapter.index, members);

    // A path that sets two members of one fork is ignored by the engine — it
    // keeps the old value rather than guess — so the party plays on holding a
    // road or a memory they did not choose. Only a path walk can see it.
    if (campaign.routeSets) {
      const { conflicts, truncated } = routeSetConflicts(chapter, campaign.routeSets);
      for (const { ending, set, flags } of conflicts) {
        rep.fail(
          `content/chapters/${id}.json`,
          `/scenes/${ending}`,
          `a path to this ending sets ${flags.join(" and ")}, two members of route set "${set}"`,
          "The engine keeps neither. Set a route set once per path, on the edge that decides it.",
        );
        ok = false;
      }
      if (truncated) {
        rep.warn(`content/chapters/${id}.json has too many paths to check its route sets fully`, "Simplify the graph or raise the budget in route-paths.mjs.");
      }
    }
  });

  // A backfill flag is read off the attempt's saved flags, and only route-set
  // members are ever saved. Anything else would silently never pay.
  const carriedFlags = new Set(Object.values(campaign.routeSets ?? {}).flat());
  for (const flag of Object.keys(campaign.purseBackfill?.byFlag ?? {})) {
    if (!carriedFlags.has(flag)) {
      fail("/purseBackfill/byFlag", `"${flag}" is not in any routeSets entry, so no saved attempt ever holds it`);
    }
  }

  for (const [path, problem, hint] of lastTimeProblems(campaign, items)) fail(path, problem, hint);

  // The prologue and chapter plates (docs/story-plates.md): short static words, a painting each,
  // and never a prologue and a plate on the same start.
  const stoneNames = Object.entries(items ?? {})
    .filter(([id]) => id.startsWith("facet_"))
    .map(([, item]) => String(item?.name ?? "").replace(/^the\s+/i, "").toLowerCase())
    .filter((name) => name !== "");
  for (const { path, problem, hint } of plateProblems(campaign, chaptersById, stoneNames)) fail(path, problem, hint);

  if (campaignMode(campaign) === "graph") return checkGraphCampaign(rep, f, campaign, chaptersById, fail, ok, items, classIds);

  /*
   * Beats are the save unit and the player sees "Chapter 3 of 6" - a gap here is
   * a bug in the progress UI long before anyone notices the content. Indexes are
   * no longer *unique*, though: a routed beat is several chapter files sharing
   * one index, so what has to run 1..n is the set of distinct indexes.
   */
  const ordered = [...beats.keys()].sort((a, b) => a - b);
  ordered.forEach((index, i) => {
    if (index !== i + 1) {
      const names = (beats.get(index) ?? []).map((chapter) => chapter.id).join(", ");
      fail(
        "/chapters",
        `beat ${index} (${names}) is out of sequence; the listed chapters must cover beats 1..${ordered.length} with no gaps`,
      );
    }
  });

  /*
   * A routed beat has to be *complete*. This is the check the whole feature
   * exists for: author two of three roads, and a party that took the third
   * arrives at a beat with no chapter in it and the run stops dead — at a
   * table, mid-evening, with no way forward. A declared set is the only thing
   * that can notice an absence, which is why `routeSets` is authored rather
   * than inferred from the files that happen to exist.
   */
  const routeSets = campaign.routeSets ?? {};

  for (const index of ordered) {
    const members = beats.get(index) ?? [];
    const routed = members.filter((chapter): chapter is Chapter & { route: ChapterRoute } => Boolean(chapter.route));

    if (routed.length === 0) {
      // An unrouted beat is one chapter. Two files sharing an index with no
      // route between them is the old duplicate-index bug wearing a new hat:
      // nothing could ever choose one.
      if (members.length > 1) {
        const names = members.map((chapter) => chapter.id).join(", ");
        fail("/chapters", `beat ${index} has ${members.length} chapters (${names}) and no routes; only a routed beat may share an index`);
      }
      continue;
    }
    if (routed.length !== members.length) {
      const plain = members.filter((chapter) => !chapter.route).map((chapter) => chapter.id).join(", ");
      fail("/chapters", `beat ${index} mixes routed and unrouted chapters (${plain} declare no route); every member of a routed beat needs one`);
      continue;
    }

    const sets = new Set(routed.map((chapter) => chapter.route.set));
    if (sets.size > 1) {
      fail("/chapters", `beat ${index} draws from more than one route set (${[...sets].join(", ")}); a beat is chosen along one axis`);
      continue;
    }
    const setName = [...sets][0] ?? "";
    const declared = routeSets[setName];
    if (!declared) {
      fail("/chapters", `beat ${index} uses route set "${setName}", which the campaign does not declare in routeSets`);
      continue;
    }

    const covered = routed.map((chapter) => chapter.route.flag);
    const duplicates = covered.filter((flag, at) => covered.indexOf(flag) !== at);
    if (duplicates.length > 0) {
      fail("/chapters", `beat ${index} has two chapters on route "${duplicates[0]}"; each member of a beat takes a different one`);
      continue;
    }
    const missing = declared.filter((flag) => !covered.includes(flag));
    const unknown = covered.filter((flag) => !declared.includes(flag));
    if (missing.length > 0) {
      fail(
        "/chapters",
        `beat ${index} is missing route(s) ${missing.join(", ")} of set "${setName}"`,
        "a party that took that road would reach this beat with no chapter to enter",
      );
    }
    if (unknown.length > 0) {
      fail("/chapters", `beat ${index} declares route(s) ${unknown.join(", ")}, which are not in set "${setName}"`);
    }
  }

  if (ok) {
    const routed = ordered.filter((index) => (beats.get(index) ?? []).length > 1).length;
    const shape = routed > 0 ? `, ${routed} routed` : "";
    rep.ok(`${f}  campaign  (${campaign.chapters.length} chapter(s), ${ordered.length} beat(s)${shape})`);
  }
  return ok;
}

/**
 * The graph half of `checkCampaign` (#192, docs/campaigns/graph-campaigns.md).
 *
 * A graph campaign chooses its next chapter by edge, so none of the beat
 * arithmetic above applies — no 1..n, no route set coverage — and running it
 * anyway would fail every graph whose chapters share an act number. What
 * applies instead is that every name in the declaration resolves
 * (`parseCampaignGraph`, the same check the server makes at startup), and
 * that no chapter still claims a routed beat nothing would ever read.
 *
 * Once every name resolves, the graph is *walked* (#193,
 * packages/shared/src/campaign-graph-lint.ts): reachability, dead ends,
 * unintentional cycles, `irreversible` claims, locked edges nothing opens, and
 * a search over journey states for a party that can be stranded. Errors fail
 * the build; warnings print. The file text is read once more for a repeated
 * node or edge id, which `JSON.parse` would silently merge.
 *
 * Ordered campaigns never get here (checkCampaign returns to its beat rules
 * first), so Gemfall's output is untouched.
 */
function checkGraphCampaign(
  rep: Report,
  f: string,
  campaign: Campaign,
  chaptersById: ReadonlyMap<string, Chapter>,
  fail: Fail,
  okSoFar: boolean,
  items: ItemCatalog | null = null,
  classIds: readonly string[] | null = null,
): boolean {
  let ok = okSoFar;
  campaign.chapters.forEach((id, i) => {
    if (chaptersById.get(id)?.route) {
      fail(
        `/chapters/${i}`,
        `chapter "${id}" declares a route, but a graph campaign chooses its chapters by edge`,
        "Drop `route` from the chapter and express the choice as edges with `when`.",
      );
      ok = false;
    }
  });
  for (const { path, key } of duplicateJsonKeys(rep.set.text(f))) {
    fail(path, `DUPLICATE_KEY: "${key}" appears twice in the same object, so JSON keeps only the last`, "Give each node and each edge its own id; the first one is silently dropped.");
    ok = false;
  }
  const { graph, problems } = parseCampaignGraph(campaign);
  for (const { path, problem } of problems) {
    fail(path, problem);
    ok = false;
  }
  if (graph) {
    // An environment keyed on the world (#220) names facts this graph
    // declares, with tests their values can pass — the same rule a graph
    // condition's `facts` is held to. Unknown, it could never hold.
    for (const id of campaign.chapters ?? []) {
      const chapter = chaptersById.get(id);
      for (const [sceneId, scene] of Object.entries(chapter?.scenes ?? {})) {
        (wide(scene).environment?.variants ?? []).forEach((variant, i) => {
          for (const [factId, test] of Object.entries(variant?.when?.facts ?? {})) {
            const at = `content/chapters/${id}.json /scenes/${sceneId}/environment/variants/${i}/when/facts/${factId}`;
            const fact = graph.facts?.[factId];
            if (!fact) {
              fail(at, `"${factId}" is not a world fact this campaign declares, so the variant can never hold`);
              ok = false;
              continue;
            }
            for (const { path, problem } of factTestProblems(fact, test)) {
              fail(`${at}${path}`, problem);
              ok = false;
            }
          }
        });
      }
    }
  }
  let walked = "";
  if (graph && items) {
    // A rift action way that needs a carried item (#199) names one the
    // catalog has — the same check a chapter choice's `requiresItem` gets.
    for (const id of graph.edgeOrder) {
      for (const kind of RIFT_ACTION_KINDS) {
        for (const { rule, at } of riftActionWays(graph.edges[id]?.rift, kind)) {
          (rule.requires?.anyItem ?? []).forEach((item, i) => {
            if (items[item]) return;
            fail(`/graph/edges/${id}/rift/${at}/requires/anyItem/${i}`, `item "${item}" is not in content/items.json`);
            ok = false;
          });
        }
      }
    }
  }
  if (graph) {
    // A chapter that did not load is unknown to the search (it may set any
    // flag), the conservative reading; a loaded one is read for its setFlags.
    const chapterFlags = (id: string): ReturnType<typeof chapterFlagWrites> | undefined => {
      const chapter = chaptersById.get(id);
      return chapter ? chapterFlagWrites(chapter) : undefined;
    };
    const fingerprint = graphFingerprint(campaign, chapterFlags);
    const proofFile = `${CONTENT}/${graphProofPath(campaign.id)}`;
    const proof = rep.set.has(proofFile) ? (rep.set.json(proofFile) as GraphProof | null) : null;
    if (proof && proof.fingerprint === fingerprint && proof.checker === rep.checker) {
      // Walked already, by this checker, over exactly this graph.
      for (const w of proof.warnings) rep.warn(`${f} ${w.path}  ${w.code}: ${w.message}`, w.hint);
      walked = `, walked ${proof.states} state(s), proven`;
    } else {
      const { findings, search } = lintCampaignGraph(graph, { chapterFlags, routeSets: campaign.routeSets });
      const warnings = [];
      for (const finding of findings) {
        if (finding.severity === "error") {
          fail(finding.path, `${finding.code}: ${finding.message}`, finding.hint);
          ok = false;
        } else {
          rep.warn(`${f} ${finding.path}  ${finding.code}: ${finding.message}`, finding.hint);
          warnings.push({ path: finding.path, code: finding.code, message: finding.message, hint: finding.hint });
        }
      }
      walked = search.complete ? `, walked ${search.states} state(s)` : "";
      if (ok && search.complete && rep.writeProofs) {
        const record = { campaign: campaign.id, fingerprint, checker: rep.checker, states: search.states, warnings };
        const text = JSON.stringify({ $comment: PROOF_COMMENT, ...record }, null, 2) + "\n";
        rep.set.writeText(proofFile, text);
        rep.written.push({ path: proofFile, text });
        rep.write?.(proofFile, text);
        walked += ", proof written";
      } else if (ok && search.complete) {
        // A missing or stale proof is not a failure: the proof is a cache nobody commits
        // (tools/content/graph-proofs.ts), and this walk just did the work it stands for.
        walked += proof ? ", proof stale and not rewritten" : ", no proof recorded";
      }
    }
  }
  if (graph && classIds && !rep.classPlacesOff && campaign.id !== "gemfall" && campaign.chapters.every((id) => chaptersById.has(id))) {
    // Class places (#313, docs/class-mastery.md §2): all four, by a way every party has.
    const reach = classPlaceReach(campaign, campaign.chapters.flatMap((id) => chaptersById.get(id) ?? []), classIds);
    const verdict = classPlaceVerdict(campaign.id, reach, rep.classPlaceAllow);
    for (const message of verdict.errors) {
      fail("/graph", `CLASS_PLACE: ${message}`, "Add the room to a chapter's rest scene (docs/class-mastery.md §2), or make its way in ungated.");
      ok = false;
    }
    for (const message of verdict.warnings) rep.warn(`${f}  CLASS_PLACE: ${message}`, "Remove the campaign from tools/content/class-place-allow.json once its rooms exist.");
  }
  if (ok && graph) {
    rep.ok(
      `${f}  campaign  (graph v${graph.version}: ${graph.nodeOrder.length} node(s), ${graph.edgeOrder.length} edge(s), ${graph.endings.length} ending(s)${walked})`,
    );
  }
  return ok;
}

// ----------------------------------------------------------------------------- driver

/**
 * The world map's places point at each other (a settlement names its biome)
 * and the painting it keys must exist, or the phone draws the party on a
 * missing image.
 */
function checkWorld(rep: Report, f: string, world: WorldMap): void {
  let ok = true;
  for (const [slug, place] of Object.entries(world.places)) {
    if (place.parent !== null && !world.places[place.parent]) {
      rep.fail(f, `/places/${slug}/parent`, `"${place.parent}" is not a place on the map`);
      ok = false;
    }
  }
  if (!rep.set.exists(world.image.src.replace(/^\//, ""))) {
    rep.fail(f, "/image/src", `${world.image.src} is not in the repo`, "The map is the painting; ship it under assets/world/.");
    ok = false;
  }
  const sheets: [at: string, sheet: { image: { width: number; height: number }; tiles: WorldTile[] }][] = [];
  for (const [slug, region] of Object.entries(world.regions ?? {})) {
    const at = `/regions/${slug}`;
    const fail = (message: string): void => { rep.fail(f, at, message); ok = false; };
    if (world.places[slug]?.id !== region.placeId) fail("regional sheet must reference its canonical place");
    const b = region.bounds;
    if (b.x + b.width > 1000 || b.y + b.height > 1000) fail("regional bounds extend outside the realm");
    sheets.push([at, region]);
  }
  let previousWidth = 0;
  const atlas = world.atlas;
  for (const [index, level] of (atlas?.levels ?? []).entries()) {
    if (level.image.width <= previousWidth) { rep.fail(f, "/atlas/levels", "atlas levels must increase in resolution"); ok = false; }
    previousWidth = level.image.width;
    if (atlas && Math.abs(level.image.height - level.image.width * atlas.image.height / atlas.image.width) > 1) {
      rep.fail(f, "/atlas/levels", "atlas levels must preserve the master aspect ratio"); ok = false;
    }
    sheets.push([`/atlas/levels/${index}`, level]);
  }
  if (atlas && previousWidth !== atlas.image.width) {
    rep.fail(f, "/atlas/levels", "atlas needs its native resolution level"); ok = false;
  }
  const patchIds = new Set<string>();
  for (const [index, patch] of (atlas?.patches ?? []).entries()) {
    const at = `/atlas/patches/${index}`;
    if (patchIds.has(patch.id) || patch.bounds.x + patch.bounds.width > 1000 || patch.bounds.y + patch.bounds.height > 1000) {
      rep.fail(f, at, "detail sections need unique ids and bounds inside the realm"); ok = false;
    }
    patchIds.add(patch.id);
    sheets.push([at, patch]);
  }
  const knownPlaces = new Set(Object.values(world.places).map((place) => place.id));
  const routeIds = new Set<string>();
  for (const route of world.routes ?? []) {
    if (routeIds.has(route.id) || [...route.connects, ...(route.via ? [route.via] : [])].some((id) => !knownPlaces.has(id))) {
      rep.fail(f, "/routes", "route ids must be unique and all endpoints must be mapped places"); ok = false;
    }
    routeIds.add(route.id);
  }
  for (const [at, region] of sheets) {
    const fail = (message: string): void => { rep.fail(f, at, message); ok = false; };
    let area = 0;
    for (const [index, tile] of region.tiles.entries()) {
      if (!rep.set.exists(tile.src.replace(/^\//, ""))) fail(`missing tile ${tile.src}`);
      if (tile.x + tile.width > region.image.width || tile.y + tile.height > region.image.height) fail("tile extends outside its sheet");
      area += tile.width * tile.height;
      for (const earlier of region.tiles.slice(0, index)) {
        if (tile.x < earlier.x + earlier.width && earlier.x < tile.x + tile.width &&
            tile.y < earlier.y + earlier.height && earlier.y < tile.y + tile.height) fail("regional tiles overlap");
      }
    }
    if (area !== region.image.width * region.image.height) fail("regional tiles must cover the entire sheet without gaps");
  }
  if (ok) rep.ok(`${f}  world map  (${Object.keys(world.places).length} places, painting present)`);
}

/**
 * Judges a content tree.
 *
 * Reads nothing but `set`, apart from three things that are this checkout's
 * whichever tree is judged: the art a scene's cast and story props point at
 * (present or not), the class-place allow list, and the checker's fingerprint.
 * Changes nothing, with one exception: under `writeProofs` a clean graph walk
 * is written into `set` (and handed to `options.write`, and listed in the
 * result's `written`).
 *
 * Returns `ok`, the exit `code` the command line would give (0 or 1), every
 * failure as a finding (`file`, `at`, `scene`, `rule`, `message`, `hint`),
 * the warnings, and the whole report as `events` for `renderReport`.
 */
export function validateContent(set: ContentSet, options: ValidateOptions = {}): ValidationResult {
  const rep = new Report(set, options);
  rep.emit({ kind: "title" });
  check(rep);
  rep.emit({ kind: "summary", passed: rep.passed, warnings: rep.warnings.length, failures: rep.failures.length });
  const ok = rep.failures.length === 0;
  return { ok, code: ok ? 0 : 1, findings: rep.findings, warnings: rep.warnings, passed: rep.passed, events: rep.events, written: rep.written };
}

function check(rep: Report): void {
  const ajv = rep.under("schema", () => loadSchemas(rep));
  if (rep.failures.length) return;

  // --- rules + items first: chapters are checked against them
  rep.section("rules & items");
  const rulesPath = "content/rules.json";
  const itemsPath = "content/items.json";

  const rules = rep.set.has(rulesPath) ? readJson<RulesContent>(rep, rulesPath) : null;
  if (!rules) rep.fail(rulesPath, "", "content/rules.json is missing");
  else if (validateAgainstSchema(rep, ajv, "rules", rulesPath, rules)) rep.under("rules", () => checkRules(rep, rulesPath, rules));

  const items = rep.set.has(itemsPath) ? readJson<ItemCatalog>(rep, itemsPath) : null;
  if (!items) rep.fail(itemsPath, "", "content/items.json is missing");
  else if (validateAgainstSchema(rep, ajv, "items", itemsPath, items)) rep.under("items", () => checkItems(rep, itemsPath, items));

  // --- abilities, checked against rules.json: what every card actually does
  const abilitiesPath = "content/abilities.json";
  const abilities = rep.set.has(abilitiesPath) ? readJson<AbilitiesFile>(rep, abilitiesPath) : null;
  if (!abilities) {
    rep.fail(
      abilitiesPath,
      "",
      "content/abilities.json is missing",
      "Without it every class signature and species action is a card that does nothing when tapped.",
    );
  } else if (validateAgainstSchema(rep, ajv, "abilities", abilitiesPath, abilities) && rules) {
    rep.under("abilities", () => checkAbilities(rep, abilitiesPath, abilities, rules, rulesPath));
  }

  // --- the world map: generated from canon, read by the phone's map
  const worldPath = "content/world.json";
  const world = rep.set.has(worldPath) ? readJson<WorldMap>(rep, worldPath) : null;
  if (!world) {
    rep.fail(worldPath, "", "content/world.json is missing", "Run `npm run canon:world`.");
  } else if (validateAgainstSchema(rep, ajv, "world", worldPath, world)) {
    rep.under("world", () => checkWorld(rep, worldPath, world));
  }

  // --- help: the words behind every "?", long-press and the join line (#256)
  const helpPath = "content/help.json";
  const help = rep.set.has(helpPath) ? readJson<HelpContent>(rep, helpPath) : null;
  if (!help) {
    rep.fail(helpPath, "", "content/help.json is missing", "Without it no screen can say what it is for, and the shared screen cannot say how to join.");
  } else if (validateAgainstSchema(rep, ajv, "help", helpPath, help)) {
    const problems = helpProblems(help);
    rep.under("help", () => {
      for (const problem of problems) rep.fail(helpPath, problem.at, problem.message);
    });
    if (!problems.length) rep.ok(`${helpPath}  help  (every player surface, the three long-press kinds and the join line, in the child's voice)`);
  }

  // --- the field guide: which canon ids a scene may say it discovers
  const fieldGuidePath = "content/field-guide.json";
  const fieldGuide = rep.set.has(fieldGuidePath) ? readJson<FieldGuide>(rep, fieldGuidePath) : null;
  if (!fieldGuide) {
    rep.warn("content/field-guide.json is missing", "Run `npm run canon:field-guide` — `discovers` tags cannot be checked without it.");
  }

  // Biome list lives in the art contract; content and art must not drift apart.
  let biomes: string[] | null = null;
  let backgroundOnlyBiomes: string[] = [];
  if (rep.set.has(MANIFEST)) {
    const manifest = readJson<AssetManifest>(rep, MANIFEST);
    biomes = manifest?.biomes ?? null;
    backgroundOnlyBiomes = manifest?.backgroundOnlyBiomes ?? [];
  }

  // --- maps, before chapters: an encounter is checked against them
  rep.section("maps");
  const mapFiles = rep.set.list("content/maps");
  const mapIds = new Set<string>();
  const mapsById = new Map<string, EncounterMap>();
  for (const file of mapFiles) {
    const map = readJson<EncounterMap>(rep, file);
    if (!map) continue;
    if (!validateAgainstSchema(rep, ajv, "map", file, map)) continue;
    rep.under("map", () => {
      checkMap(rep, file, map);
      if (mapIds.has(map.id)) rep.fail(file, "/id", `duplicate map id "${map.id}"`);
    });
    mapIds.add(map.id);
    mapsById.set(map.id, map);
  }
  if (mapFiles.length) rep.ok(`content/maps  ${mapFiles.length} map(s)  (bounded arenas, spawns open and reachable)`);

  // --- the bestiary: canon's creatures, projected. Generated, never edited.
  const bestiaryPath = "content/bestiary.json";
  const bestiary = rep.set.has(bestiaryPath) ? readJson<Bestiary>(rep, bestiaryPath) : null;
  if (!bestiary) {
    rep.warn("content/bestiary.json is missing", "Run `npm run canon:bestiary` — enemy stats cannot be checked against canon without it.");
  } else {
    rep.ok(`content/bestiary.json  ${Object.keys(bestiary.creatures ?? {}).length} creature(s) projected from canon`);
  }

  // --- chapters
  rep.section("chapters");
  const chapterFiles = rep.set.list("content/chapters");
  if (!chapterFiles.length) rep.warn("no chapters found", "content/chapters/ is empty.");
  const chaptersById = new Map<string, Chapter>();
  const brokenChapterIds = new Set<string>();

  // Flags each campaign carries between chapters — every member of every
  // declared route set, and a graph campaign's declared journey flags
  // (`journeyFlags`: the same carry rule, widened). Read before the chapters
  // so a chapter may gate on a flag an earlier chapter of its campaign set.
  // Malformed campaigns are reported below, in their own section; here they
  // simply carry nothing.
  const carriedByCampaign = new Map<string | undefined, Set<string>>();
  for (const file of rep.set.list("content/campaigns")) {
    let campaign: Partial<Campaign> | null;
    try {
      campaign = rep.set.json(file) as Partial<Campaign> | null;
    } catch {
      continue;
    }
    const routeSets = campaign && typeof campaign.routeSets === "object" ? campaign.routeSets : undefined;
    const graph = campaign && typeof campaign.graph === "object" ? campaign.graph : undefined;
    carriedByCampaign.set(campaign?.id, new Set(journeyFlags({ routeSets: routeSets ?? undefined, graph: graph ?? undefined })));
  }

  for (const file of chapterFiles) {
    const chapter = readJson<Chapter>(rep, file);
    if (!chapter) {
      brokenChapterIds.add(idOf(file));
      continue;
    }
    if (!validateAgainstSchema(rep, ajv, "chapter", file, chapter)) {
      brokenChapterIds.add(idOf(file));
      continue;
    }
    const carried = carriedByCampaign.get(chapter.campaignId) ?? new Set<string>();
    rep.under("chapter", () => checkChapter(rep, file, chapter, { items, rules, biomes, backgroundOnlyBiomes, mapIds, mapsById, bestiary, carried, fieldGuide, world }));
    chaptersById.set(chapter.id, chapter);
  }

  rep.under("voice-cast", () => checkVoiceCast(rep, ajv));
  rep.under("voice-lexicon", () => checkLexicon(rep, ajv));
  rep.under("voice-script", () => checkVoiceScripts(rep, ajv, chaptersById));
  rep.under("fitting-stall", () => checkFittingStall(rep, rules, chaptersById, brokenChapterIds));
  rep.under("matchups", () => checkMatchups(rep, rules, abilities, bestiary, chaptersById));

  // --- campaigns
  rep.section("campaigns");
  const campaignFiles = rep.set.list("content/campaigns");
  if (!campaignFiles.length) rep.warn("no campaigns found", "content/campaigns/ is empty.");
  const referenced = new Set<string>();

  const loadedCampaigns: { file: string; campaign: Campaign }[] = [];
  for (const file of campaignFiles) {
    const campaign = readJson<Campaign>(rep, file);
    if (!campaign) continue;
    if (!validateAgainstSchema(rep, ajv, "campaign", file, campaign)) continue;
    rep.under("campaign", () => checkCampaign(rep, file, campaign, chaptersById, brokenChapterIds, items, rules ? Object.keys(rules.classes ?? {}) : null));
    for (const id of campaign.chapters) referenced.add(id);
    loadedCampaigns.push({ file, campaign });
  }

  // Prerequisites (#221) are a fact about the whole set - an unknown campaign
  // or a cycle cannot be seen from one file - so they are checked once every
  // campaign has been read. The same function the server's loader runs.
  const fileOf = new Map(loadedCampaigns.map(({ file, campaign }) => [campaign.id, file]));
  rep.under("campaign-prerequisites", () => {
    for (const { campaignId, path, problem } of prerequisiteProblems(loadedCampaigns.map((c) => c.campaign))) {
      rep.fail(
        fileOf.get(campaignId) ?? "",
        path,
        problem,
        "Campaign.requires lists campaigns the household must finish first; see schemas/campaign.schema.json.",
      );
    }
  });

  // The class-place allow-list (#313) names graph campaigns in content/campaigns;
  // an entry for anything else, or without a reason, is stale or hides a gap.
  const graphIds = new Set(loadedCampaigns.filter(({ campaign }) => campaignMode(campaign) === "graph").map(({ campaign }) => campaign.id));
  rep.under("class-place-allow", () => {
    for (const [id, reason] of Object.entries(rep.classPlaceAllow)) {
      const at = "tools/content/class-place-allow.json";
      if (!graphIds.has(id)) rep.fail(at, `/${id}`, `"${id}" is not a graph campaign in content/campaigns, so there is nothing to allow`, "Remove the entry.");
      else if (typeof reason !== "string" || !reason.trim()) rep.fail(at, `/${id}`, "an allow-list entry needs a one-line reason", "Say why the campaign has no class places yet.");
    }
  });

  rep.under("campaign", () => {
    for (const [id, chapter] of chaptersById) {
      if (!referenced.has(id)) {
        rep.fail(
          `content/chapters/${id}.json`,
          "/campaignId",
          `no campaign lists this chapter (it claims campaign "${chapter.campaignId}")`,
          "An unlisted chapter can never be reached from the campaign screen.",
        );
      }
    }
  });

  rep.under("camp", () => checkCamp(rep, ajv, chaptersById, brokenChapterIds, new Set(loadedCampaigns.map(({ campaign }) => campaign.id))));
  rep.under("looks", () => checkLooks(rep, ajv, rules, new Set(loadedCampaigns.map(({ campaign }) => campaign.id)), chaptersById));
  rep.under("trivia", () => checkTrivia(rep, ajv, fieldGuide));
  rep.under("habitats", () => checkHabitats(rep, ajv, fieldGuide));
}

/**
 * The Field Guide quiz (docs/trivia.md §3, §5): each group's bank file and
 * the ladder against their schemas, then what the schemas cannot see
 * (trivia-bank.mjs) against the Field Guide, the looks catalog and the art on
 * disk. Every group has a file, empty or not, so a question cannot sit in a
 * file nothing loads.
 */
/**
 * Whether a quiz picture is there. The art is this checkout's, whichever tree
 * is judged (REPO_ASSETS): a staged tree carries the content, not the paintings.
 */
function quizPictureExists(rep: Report): (path: string) => boolean {
  return (path) => rep.set.exists(path) || (path.startsWith("assets/") && repoAssetExists(path.slice("assets/".length)));
}

function checkTrivia(rep: Report, ajv: Schemas, fieldGuide: FieldGuide | null): void {
  rep.section("trivia");
  const files: { path: string; data: unknown }[] = [];
  let shaped = true;
  for (const group of TRIVIA_GROUPS) {
    const path = `${TRIVIA_DIR}/${group}.json`;
    if (!rep.set.has(path)) {
      rep.fail(path, "", `${path} is missing`, "Every quiz group has its file, with an empty questions list until it is written (docs/trivia.md §3).");
      shaped = false;
      continue;
    }
    const data = readJson<unknown>(rep, path);
    if (data === null || !validateAgainstSchema(rep, ajv, "trivia", path, data)) {
      shaped = false;
      continue;
    }
    files.push({ path, data });
  }
  const known = new Set([...TRIVIA_GROUPS.map((g) => `${TRIVIA_DIR}/${g}.json`), TRIVIA_LADDER]);
  for (const stray of rep.set.list(TRIVIA_DIR)) {
    if (!known.has(stray)) rep.fail(stray, "", "is not a quiz group", `The quiz loads ${TRIVIA_GROUPS.join(", ")} and ladder.json only (shared TRIVIA_GROUPS).`);
  }
  let ladder: unknown = null;
  if (!rep.set.has(TRIVIA_LADDER)) {
    rep.fail(TRIVIA_LADDER, "", `${TRIVIA_LADDER} is missing`, "The quiz's rewards live there (docs/trivia.md §5).");
    shaped = false;
  } else {
    ladder = readJson<unknown>(rep, TRIVIA_LADDER);
    if (ladder === null || !validateAgainstSchema(rep, ajv, "trivia-ladder", TRIVIA_LADDER, ladder)) shaped = false;
  }
  if (!shaped) return;
  const looks = rep.set.has("content/looks.json") ? (rep.set.json("content/looks.json") as LookCatalog | null) : null;
  const problems = triviaBankProblems({ files, ladder, guide: fieldGuide ?? { entries: {} }, looks, exists: quizPictureExists(rep) });
  for (const { file, at, problem, hint } of problems) rep.fail(file, at, problem, hint);
  if (!problems.length) {
    const count = files.reduce((n, f) => n + ((f.data as { questions?: unknown[] }).questions?.length ?? 0), 0);
    const l = ladder as { rungs: unknown[]; firstTry: unknown[] };
    rep.ok(`${TRIVIA_DIR}  trivia  (${count} question(s) in ${files.length} group(s); ladder of ${l.rungs.length} rung(s), ${l.firstTry.length} first-try)`);
  }
}

/**
 * The creature homes of Creature Concentration's harder mode (#813): the
 * schema, then every id against the Field Guide, each with a picture, and no
 * creature, home or picture used twice, so a card never has two partners.
 */
function checkHabitats(rep: Report, ajv: Schemas, fieldGuide: FieldGuide | null): void {
  rep.section("habitats");
  const path = "content/habitats.json";
  const catalog = rep.set.has(path) ? readJson<HabitatCatalog>(rep, path) : null;
  if (!catalog) {
    rep.fail(path, "", `${path} is missing`, "Creature Concentration's creature homes live there.");
    return;
  }
  if (!validateAgainstSchema(rep, ajv, "habitats", path, catalog) || !fieldGuide?.entries) return;
  const exists = quizPictureExists(rep);
  const ids = new Set<string>();
  const pictures = new Set<string>();
  let ok = true;
  catalog.pairs.forEach((pair, i) => {
    for (const [side, category] of [["creature", "creatures"], ["habitat", "places"]] as const) {
      const id = pair[side];
      const at = `/pairs/${i}/${side}`;
      const bad = (problem: string, hint: string): void => {
        ok = false;
        rep.fail(path, at, problem, hint);
      };
      const entry = fieldGuide.entries[id];
      if (!entry || entry.category !== category) {
        bad(`"${id}" is not a ${category} entry of content/field-guide.json`, "Use a canon id the Field Guide holds.");
        continue;
      }
      if (ids.has(id)) bad(`"${id}" is used by two pairs`, "One partner per card: drop one of the pairs.");
      ids.add(id);
      const art = entry.art?.replace(/^\//, "");
      if (!art || !exists(art)) bad(`"${id}" has no picture`, "Only pictured entries can be dealt as cards.");
      else if (pictures.has(art)) bad(`"${id}" shares its picture with another card`, "Two cards that look alike have two partners.");
      else pictures.add(art);
    }
  });
  if (ok) rep.ok(`${path}  habitats  (${catalog.pairs.length} creature home(s))`);
}

/**
 * The hero looks catalog (#664, docs/hero-looks.md §3.1): its schema, then
 * what the schema cannot see (looks-catalog.mjs), against the rules, the
 * campaigns, the camp's friends, the art manifest's delivered frames and every
 * chapter's look finds (#669).
 */
function checkLooks(rep: Report, ajv: Schemas, rules: RulesContent | null, campaignIds: ReadonlySet<string>, chaptersById: ReadonlyMap<string, Chapter>): void {
  rep.section("looks");
  const path = "content/looks.json";
  const catalog = rep.set.has(path) ? readJson<LookCatalog>(rep, path) : null;
  if (!catalog) {
    rep.fail(path, "", "content/looks.json is missing", "The hero looks catalog (coats, specials, nameplate frames and titles) lives there (docs/hero-looks.md §3.1).");
    return;
  }
  if (!validateAgainstSchema(rep, ajv, "looks", path, catalog)) return;
  const campPath = "content/camp.json";
  const camp = rep.set.has(campPath) ? (rep.set.json(campPath) as Partial<CampCatalog> | null) : null;
  const problems = looksCatalogProblems({
    catalog,
    manifest: rep.assetRegistry.nameplateFrames,
    tiers: new Set(Object.keys(rules?.tierLevels ?? {})),
    classes: new Set(Object.keys(rules?.classes ?? {})),
    campaigns: campaignIds,
    friends: new Set((camp?.friends ?? []).map((f) => f.id)),
    species: new Set(Object.keys(rules?.species ?? {})),
    chapters: chaptersById,
  });
  const failures = problems.filter((p) => !p.warning);
  for (const { file, at, problem, hint } of failures) rep.fail(file, at, problem, hint);
  for (const { file, problem, hint } of problems.filter((p) => p.warning)) rep.warn(`${file}: ${problem}`, hint);
  if (!failures.length) {
    const finds = [...chaptersById.values()].reduce((n, chapter) => n + chapterLookFinds(chapter).length, 0);
    rep.ok(`${path}  looks  (${catalog.coats.length} coat(s), ${(catalog.specials ?? []).length} special(s), ${catalog.nameplates.length} frame(s), ${catalog.titles.length} title(s), ${finds} look find(s))`);
  }
}

/**
 * The camp catalog (#618, docs/camp.md §4, §5, §9): its schema, then every
 * rule the schema cannot see (camp-catalog.mjs), against the manifest's camp
 * art and every chapter's finds. A chapter with a find and no catalog is a
 * failure too, so a find can never reach the table unchecked.
 */
function checkCamp(rep: Report, ajv: Schemas, chaptersById: ReadonlyMap<string, Chapter>, brokenChapterIds: ReadonlySet<string>, campaignIds: ReadonlySet<string>): void {
  rep.section("camp");
  const path = "content/camp.json";
  const catalog = rep.set.has(path) ? readJson<CampCatalog>(rep, path) : null;
  if (!catalog) {
    rep.fail(path, "", "content/camp.json is missing", "The camp's pieces, shops, kit catalog and milestones live there (docs/camp.md §9).");
    return;
  }
  if (!validateAgainstSchema(rep, ajv, "camp", path, catalog)) return;
  const problems = campCatalogProblems({
    catalog,
    manifest: rep.assetRegistry.camp,
    chapters: chaptersById,
    brokenChapters: brokenChapterIds,
    campaigns: campaignIds,
    milestones: MILESTONE_KIT_PIECES,
    castFigures: rep.assetRegistry.castFigures ?? [],
  });
  for (const { file, at, problem, hint } of problems) rep.fail(file, at, problem, hint);
  if (!problems.length) {
    const finds = [...chaptersById.values()].reduce((n, chapter) => n + chapterFinds(chapter).length, 0);
    const befriends = [...chaptersById.values()].reduce((n, chapter) => n + chapterBefriends(chapter).length, 0);
    rep.ok(`${path}  camp  (${catalog.crewPieces.length} crew pieces, ${catalog.shops.length} shop(s), ${catalog.friends.length} friend(s), every id declared art, ${finds} find(s) and ${befriends} befriend(s) through declared offers)`);
  }
}

/**
 * The Exchange's fitting stall (#312, docs/class-mastery.md §1): rules.json
 * names the scenes it stands in, and the schema cannot see whether they are
 * there. A stall that names a scene nobody can stand in, one a party could
 * never answer in, or a class's room would fail at the table instead of here.
 */
function checkFittingStall(rep: Report, rules: RulesContent | null, chaptersById: ReadonlyMap<string, Chapter>, brokenChapterIds: ReadonlySet<string>): void {
  const stall = rules?.fittingStall;
  if (!stall) return;
  const f = "content/rules.json";
  let ok = true;
  const bad = (path: string, problem: string, hint?: string): void => {
    ok = false;
    rep.fail(f, path, problem, hint);
  };
  stall.stands.forEach(({ chapterId, sceneId }, i) => {
    const at = `/fittingStall/stands/${i}`;
    if (brokenChapterIds.has(chapterId)) return;
    const chapter = chaptersById.get(chapterId);
    if (!chapter) return bad(`${at}/chapterId`, `no chapter "${chapterId}"`);
    if (chapter.index !== 1) {
      bad(`${at}/chapterId`, `"${chapterId}" is chapter ${chapter.index} of its campaign`, "The stall stands where a campaign opens, while its heroes are new: its first chapter.");
    }
    const authored = chapter.scenes?.[sceneId];
    if (!authored) return bad(`${at}/sceneId`, `"${chapterId}" has no scene "${sceneId}"`);
    const scene = wide(authored);
    if (scene.type !== "story" && scene.type !== "choice_point") {
      bad(`${at}/sceneId`, `"${sceneId}" is a ${scene.type} scene`, "The stall stands in a story or choice_point scene, as a class place does.");
    }
    if (Array.isArray(scene.choices) && scene.choices.length === 0) {
      bad(`${at}/sceneId`, `"${sceneId}" ends the chapter - nobody would get to answer before it closed`);
    }
    if (scene.classPlace !== undefined) {
      bad(`${at}/sceneId`, `"${sceneId}" is already the ${scene.classPlace} class place`, "One kind of class change per scene.");
    }
    // The way on waits for every new hero's answer, so it must be a plain
    // "go on": one choice, open to everybody. A vote or a gated choice held
    // behind the wait would be a decision the stall is sitting on.
    const choices = Array.isArray(scene.choices) ? scene.choices : [];
    if (choices.length > 1) {
      bad(`${at}/sceneId`, `"${sceneId}" has ${choices.length} choices - the stall's wait would hold a decision`, "Stand it in a scene whose only choice is the way on.");
    }
    for (const choice of choices) {
      const gates = (["requiresSpecies", "requiresClass", "requiresFlag", "requiresItem", "when"] as const).filter((key) => choice[key] !== undefined);
      if (gates.length > 0) {
        bad(`${at}/sceneId`, `"${sceneId}"'s choice "${choice.id}" is gated (${gates.join(", ")})`, "The stall stands where everybody walks on the same way.");
      }
    }
  });
  // Shown on the shared screen in whichever campaign it stands in, Gemfall
  // included, so it keeps Gemfall's house rules (gemfall-authoring.md).
  if (/\u2014/.test(stall.narration)) bad("/fittingStall/narration", "has an em dash", "Gemfall text uses none.");
  if (ok) rep.ok(`${f}  fitting stall (${stall.stands.length} stand${stall.stands.length === 1 ? "" : "s"})`);
}

/**
 * Matchups (docs/matchups.md): every id an edge, a bestiary creature or a
 * chapter names is one the table defines, every edge does something, and no
 * number is bigger than the design's 2. The schema checks shapes; this checks
 * that the words point somewhere.
 *
 * A trait or check-tag id is checked only once that vocabulary has entries:
 * an empty `traits` or `checkTags` table is a table still being written, and
 * failing every creature against it would say nothing useful.
 */
const MATCHUP_CAP = 2;
const UNIVERSAL_ABILITY_IDS = ["attack", "help_up", "ready"];

function checkMatchups(rep: Report, rules: RulesContent | null, abilities: AbilitiesFile | null, bestiary: Bestiary | null, chaptersById: ReadonlyMap<string, Chapter>): void {
  const m = rules?.matchups;
  if (!m) return;
  const f = "content/rules.json";
  let ok = true;
  const bad = (file: string, path: string, problem: string, hint?: string): void => {
    ok = false;
    rep.fail(file, path, problem, hint);
  };
  const asList = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const traitIds = new Set(Object.keys(m.traits ?? {}));
  const tagIds = new Set(Object.keys(m.checkTags ?? {}));
  const speciesIds = new Set(Object.keys(rules.species ?? {}));
  const classIds = new Set(Object.keys(rules.classes ?? {}));
  const abilityIds = new Set([...UNIVERSAL_ABILITY_IDS, ...Object.keys(abilities?.abilities ?? {})]);
  // The moves that roll an attack: the plain swing, and every catalog ability with an `attack` effect.
  const attackAbilityIds = new Set([
    "attack",
    ...Object.entries(abilities?.abilities ?? {})
      .filter(([, def]) => (def?.effects ?? []).some((e) => e?.effect?.type === "attack"))
      .map(([id]) => id),
  ]);
  const checkTrait = (file: string, path: string, id: string): void => {
    if (traitIds.size > 0 && !traitIds.has(id)) bad(file, path, `"${id}" is not a trait in rules.matchups.traits`, `known traits: ${[...traitIds].join(", ")}`);
  };
  const checkTag = (file: string, path: string, id: string): void => {
    if (tagIds.size > 0 && !tagIds.has(id)) bad(file, path, `"${id}" is not a check tag in rules.matchups.checkTags`, `known tags: ${[...tagIds].join(", ")}`);
  };
  const checkSpecies = (file: string, path: string, id: string): void => {
    if (!speciesIds.has(id)) bad(file, path, `"${id}" is not a species in content/rules.json`, `known species: ${[...speciesIds].join(", ")}`);
  };
  const tooBig = (n: unknown): boolean => typeof n === "number" && Math.abs(n) > MATCHUP_CAP;

  for (const [key, n] of Object.entries(m.opinion ?? {})) {
    if (tooBig(n)) bad(f, `/matchups/opinion/${key}`, `${n} is bigger than ${MATCHUP_CAP}`, "A matchup is a roll change of 1 or 2 (docs/matchups.md).");
  }

  const edgeIds = new Set();
  (m.edges ?? []).forEach((edge, i) => {
    const at = `/matchups/edges/${i}`;
    if (edgeIds.has(edge.id)) bad(f, `${at}/id`, `duplicate edge id "${edge.id}"`);
    edgeIds.add(edge.id);
    asList(edge.hero?.species).forEach((id, j) => checkSpecies(f, `${at}/hero/species${Array.isArray(edge.hero.species) ? `/${j}` : ""}`, id));
    asList(edge.hero?.class).forEach((id) => {
      if (!classIds.has(id)) bad(f, `${at}/hero/class`, `"${id}" is not a class in content/rules.json`, `known classes: ${[...classIds].join(", ")}`);
    });
    for (const key of ["roll", "damage"] as const) {
      if (tooBig(edge[key])) bad(f, `${at}/${key}`, `${edge[key]} is bigger than ${MATCHUP_CAP}`, "A matchup is a roll change of 1 or 2 (docs/matchups.md).");
    }
    const roll = edge.roll ?? 0;
    const damage = edge.damage ?? 0;
    if (roll === 0 && damage === 0) bad(f, at, `edge "${edge.id}" has no effect`, "Give it a roll (or, on an attack, a damage) of 1 or 2 either way.");
    if (damage !== 0 && edge.on !== "attack") bad(f, `${at}/damage`, `edge "${edge.id}" is on ${edge.on} and has damage`, "Only an attack edge moves damage.");
    if (edge.on === "check") {
      if (edge.foe !== undefined) bad(f, `${at}/foe`, `check edge "${edge.id}" names a foe trait`, "A check edge names check tags in `tag`.");
      if (edge.ability !== undefined) bad(f, `${at}/ability`, `check edge "${edge.id}" names an ability`);
      if (asList(edge.tag).length === 0) bad(f, `${at}/tag`, `check edge "${edge.id}" names no check tag`, "Without one it applies to no check.");
    } else if (edge.tag !== undefined) {
      bad(f, `${at}/tag`, `${edge.on} edge "${edge.id}" names a check tag`, "Tags are for check edges; a fight edge names foe traits.");
    }
    asList(edge.foe).forEach((id) => checkTrait(f, `${at}/foe`, id));
    asList(edge.tag).forEach((id) => checkTag(f, `${at}/tag`, id));
    asList(edge.ability).forEach((id) => {
      if (!abilityIds.has(id)) {
        bad(f, `${at}/ability`, `"${id}" is not an ability in content/abilities.json`);
      } else if (edge.on === "attack" && !attackAbilityIds.has(id)) {
        // An attack edge is read where a swing is rolled (encounter.ts,
        // `applyEffect` -> `swingMatchup`). A move with no `attack` effect never
        // gets there, so the edge would promise a boost that nothing ever pays.
        bad(
          f,
          `${at}/ability`,
          `attack edge "${edge.id}" names "${id}", which never rolls an attack`,
          `Attack edges may name only a move with an attack effect (${[...attackAbilityIds].join(", ")}); say a class's other moves with an edge that names no ability.`,
        );
      }
    });
  });

  for (const [key, entry] of Object.entries(bestiary?.creatures ?? {})) {
    const bf = "content/bestiary.json";
    const at = `/creatures/${key}`;
    const traits = entry.traits ?? [];
    if (!Array.isArray(traits)) bad(bf, `${at}/traits`, "traits is not a list");
    else {
      if (traits.length > 2) bad(bf, `${at}/traits`, `${traits.length} traits`, "A creature has up to two (docs/matchups.md).");
      traits.forEach((id, i) => checkTrait(bf, `${at}/traits/${i}`, id));
    }
    for (const opinion of ["likes", "dislikes"] as const) {
      const list = entry[opinion] ?? [];
      if (!Array.isArray(list)) bad(bf, `${at}/${opinion}`, `${opinion} is not a list`);
      else list.forEach((id, i) => checkSpecies(bf, `${at}/${opinion}/${i}`, id));
    }
  }

  for (const chapter of chaptersById.values()) {
    const cf = `content/chapters/${chapter.id}.json`;
    for (const [sceneId, scene] of Object.entries(chapter.scenes ?? {})) {
      if (scene.type === "check" || scene.type === "interaction") (scene.tags ?? []).forEach((id, i) => checkTag(cf, `/scenes/${sceneId}/tags/${i}`, id));
      // #567: play, sequence and cooperate take no knack, so a tag on one would promise nothing.
      if (scene.type === "interaction" && scene.tags?.length && ["play", "sequence", "cooperate"].includes(scene.interaction?.kind)) {
        bad(cf, `/scenes/${sceneId}/tags`, `a ${scene.interaction.kind} game takes no matchup tags`, "only precision, timing, tracking, memory, balance and relay games do (docs/matchups.md)");
      }
      if (scene.type === "encounter") {
        for (const enemy of scene.enemies ?? []) {
          const at = `/scenes/${sceneId}/enemies/${enemy.id}`;
          (enemy.traits ?? []).forEach((id, i) => checkTrait(cf, `${at}/traits/${i}`, id));
        }
      }
    }
  }

  if (ok) {
    const vocab = [traitIds.size ? `${traitIds.size} traits` : "no traits yet", tagIds.size ? `${tagIds.size} check tags` : "no check tags yet"].join(", ");
    rep.ok(`${f}  matchups (${(m.edges ?? []).length} edge(s), ${vocab}; every id named is defined, every edge does something, nothing above ${MATCHUP_CAP})`);
  }
}
