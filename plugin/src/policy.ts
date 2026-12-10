// The policy: loads policy/copperline.policy.yaml and policy/prices.yaml, checks them strictly, and
// DECIDES the tier for each model call. Engines only advise; this file decides.
//
// Order (same as the comment at the top of the policy file):
//   1. engine advice  2. step-up  3. step-down  4. no-switch  5. cost ceiling  6. floors (last)
// Each step that changes or blocks something records a rule id in `rulesFired`: the ids written in
// the policy file, plus the built-in ids listed in BUILT_IN_RULES.
//
// Safety properties (checked by test/invariants.test.ts on thousands of random sessions):
// - the decision is always a tier that exists, with a model;
// - it is never below the highest floor seen in the task, whatever the engine or saved state says;
// - the saved state survives JSON unchanged and contains no NaN/Infinity;
// - every switch after the first call carries a price estimate; each rule id appears at most once.

import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { estimateSwitch, listCostUsd, type ModelPrice, type SwitchEstimate } from "./cost.ts";
import { signalValue } from "./signals.ts";
import { SIGNAL_NAMES, type Effort, type EngineAdvice, type ModelChoice, type RouterState, type SessionFeatures, type SignalName } from "./types.ts";

const EFFORTS: readonly Effort[] = ["off", "minimal", "low", "medium", "high", "xhigh"];
export const ENGINE_NAMES = ["rules", "jev"] as const;
export const DELEGATE_KINDS = ["search", "review", "edit"] as const;
export type DelegateKind = (typeof DELEGATE_KINDS)[number];

/** Rule ids the code records that are not written in the policy file. */
export const BUILT_IN_RULES = {
	startTier: "START-TIER", // first call of the task used start_tier
	engineAdvice: "ENGINE-ADVICE", // confident advice for another tier (down: weighed by step-down)
	engineLowConfidence: "ENGINE-LOW-CONFIDENCE-IGNORED",
	engineInvalid: "ENGINE-ADVICE-INVALID", // advice was not a usable number; ignored
	costCeiling: "COST-CEILING", // budget spent: no step-up
	stateTierOutOfRange: "STATE-TIER-OUT-OF-RANGE", // saved tier not in this policy: moved to nearest
	stateInvalid: "STATE-INVALID-RESET", // saved state unreadable: started over
	noStepDownRule: "NO-STEP-DOWN-RULE", // engine advised lower, but the policy has no step-down rule
} as const;
const RESERVED_IDS = new Set<string>(Object.values(BUILT_IN_RULES));

export interface Policy {
	version: string;
	tiers: ModelChoice[]; // index 0 = tier 1
	startTier: number;
	costCeilingPerTaskUsd: number;
	latencyTargetSeconds: number;
	signalWindowCalls: number;
	engine: { name: (typeof ENGINE_NAMES)[number]; minConfidence: number; model?: string };
	floors: { id: string; paths: string[]; minTier: number }[];
	stepUp: { id: string; signal: SignalName; atLeast: number }[];
	stepDown: { id: string; calmCallsAtLeast: number; paysBackWithinCalls: number } | null;
	minGap: { id: string; minCallsBetweenSwitches: number } | null;
	/** Level 2: which tier runs each kind of delegated sub-task (null = no delegate tool). */
	delegate?: { id: string; maxPerTask: number; timeoutSeconds: number; byKind: Record<DelegateKind, number> } | null;
	/** The `why` text of each rule that has one, by rule id (for /route's plain-words explanations). */
	why?: Record<string, string>;
}

export interface Decision {
	policyVersion: string;
	engine: string;
	/** The engine's advice as received (null if it was not usable: see ENGINE-ADVICE-INVALID). */
	advice: EngineAdvice | null;
	/** Tier before this call (null on the first call). */
	fromTier: number | null;
	tier: number;
	choice: ModelChoice;
	switched: boolean;
	rulesFired: string[];
	/** The move made, or the step-down weighed, priced against staying (null if none). */
	considered: { tier: number; choice: ModelChoice; estimate: SwitchEstimate } | null;
	/**
	 * Every call after the first: staying on the tier in use priced against switching to each other
	 * tier, whether or not a switch was weighed. Each estimate's stayUsd is the cost of the next call if
	 * nothing changes; switchUsd the cost if this call went to that tier. Empty on the first call (no
	 * model in use yet, nothing cached to stay on).
	 */
	estimates: { tier: number; choice: ModelChoice; estimate: SwitchEstimate }[];
	/** The task's own calls at list prices (kept in the router state). */
	costSoFarUsd: number;
	/** Sub-tasks and engine calls so far; with costSoFarUsd, what the cost ceiling compares. */
	otherSpendUsd: number;
	floorTier: number;
	nextState: RouterState;
}

// ---------- reading and checking the files ----------

function fail(msg: string): never {
	throw new Error(`Policy error: ${msg}`);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string): void {
	for (const k of Object.keys(obj)) {
		if (!allowed.includes(k)) fail(`${where}: unknown setting "${k}" (allowed: ${allowed.join(", ")})`);
	}
}

function num(v: unknown, what: string, opts: { min?: number; max?: number; integer?: boolean } = {}): number {
	if (typeof v !== "number" || !Number.isFinite(v)) fail(`${what} must be a number`);
	if (opts.integer && !Number.isInteger(v)) fail(`${what} must be a whole number`);
	if (opts.min !== undefined && v < opts.min) fail(`${what} must be at least ${opts.min}`);
	if (opts.max !== undefined && v > opts.max) fail(`${what} must be at most ${opts.max}`);
	return v;
}

function list(v: unknown, what: string): unknown[] {
	if (v === undefined || v === null) return [];
	if (!Array.isArray(v)) fail(`${what} must be a list (each entry starting with "- ")`);
	return v;
}

function readYaml(text: string, what: string): unknown {
	try {
		return parse(text);
	} catch (e) {
		fail(`could not read ${what} as YAML: ${(e as Error).message}`);
	}
}

const MODEL_ID = /^[^/\s]+\/\S+$/;
const RULE_ID = /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$/;
const TOP_KEYS = ["version", "tiers", "start_tier", "cost_ceiling_per_task_usd", "latency_target_seconds", "signal_window_calls", "engine", "floors", "step_up", "step_down", "no_switch", "delegate"];

export function parsePolicy(text: string): Policy {
	const raw = readYaml(text, "the policy file");
	if (!isObj(raw)) fail("the policy file must be a set of settings");
	checkKeys(raw, TOP_KEYS, "policy");

	if ((typeof raw.version !== "string" && typeof raw.version !== "number") || String(raw.version).trim() === "") fail("'version' must be text, e.g. \"0.1.0\"");

	if (!isObj(raw.tiers)) fail("'tiers' must be a numbered set: 1: {model: ..., effort: ...}");
	const tierKeys = Object.keys(raw.tiers);
	const n = tierKeys.length;
	if (n === 0) fail("'tiers' must have at least one tier");
	for (const k of tierKeys) if (!/^[1-9]\d*$/.test(k) || Number(k) > n) fail(`tiers must be numbered 1..${n} with no gaps (found "${k}")`);
	const tiers: ModelChoice[] = [];
	const seenChoices = new Set<string>();
	for (let t = 1; t <= n; t++) {
		const e = raw.tiers[String(t)];
		if (!isObj(e)) fail(`tier ${t} must be {model: ..., effort: ...}`);
		checkKeys(e, ["model", "effort"], `tier ${t}`);
		if (typeof e.model !== "string" || !MODEL_ID.test(e.model)) fail(`tier ${t}: model must be "provider/id"`);
		if (typeof e.effort !== "string" || !EFFORTS.includes(e.effort as Effort)) fail(`tier ${t}: effort must be one of ${EFFORTS.join(", ")}`);
		const key = `${e.model} ${e.effort}`;
		if (seenChoices.has(key)) fail(`tier ${t} repeats another tier's model and effort`);
		seenChoices.add(key);
		tiers.push({ model: e.model, effort: e.effort as Effort });
	}
	const tierNum = (v: unknown, what: string) => num(v, what, { integer: true, min: 1, max: n });

	const ids = new Set<string>();
	const id = (v: unknown, where: string) => {
		if (typeof v !== "string" || !RULE_ID.test(v)) fail(`${where}: id must be CAPITALS-WITH-DASHES, e.g. UP-FAILED-COMMANDS`);
		if (RESERVED_IDS.has(v)) fail(`${where}: id ${v} is reserved for a built-in rule`);
		if (ids.has(v)) fail(`duplicate rule id ${v}`);
		ids.add(v);
		return v;
	};
	const whyById: Record<string, string> = Object.create(null);
	const why = (v: unknown, where: string) => {
		if (v !== undefined && typeof v !== "string") fail(`${where}: 'why' must be text`);
	};
	const keepWhy = <T extends { id: string }>(rule: T, v: unknown): T => {
		if (typeof v === "string" && v.trim()) whyById[rule.id] = v.trim();
		return rule;
	};

	if (!isObj(raw.engine)) fail("'engine' must be {name: ..., min_confidence: ...}");
	checkKeys(raw.engine, ["name", "min_confidence", "model"], "engine");
	if (raw.engine.model !== undefined && (typeof raw.engine.model !== "string" || !MODEL_ID.test(raw.engine.model))) fail('engine.model must be "provider/id", e.g. "openrouter/typesafe/jev-1.14"');
	const engineName = raw.engine.name ?? "rules";
	if (typeof engineName !== "string" || !(ENGINE_NAMES as readonly string[]).includes(engineName)) fail(`engine.name must be one of ${ENGINE_NAMES.join(", ")}`);
	if (engineName === "jev" && raw.engine.model === undefined) fail("engine jev needs engine.model (the decision model to ask)");

	const floors = list(raw.floors, "floors").map((f, i) => {
		const where = `floors entry ${i + 1}`;
		if (!isObj(f)) fail(`${where} must be {id, paths, min_tier}`);
		checkKeys(f, ["id", "paths", "min_tier", "why"], where);
		why(f.why, where);
		const paths = list(f.paths, `${where}.paths`);
		if (!paths.length || paths.some((p) => typeof p !== "string" || p.trim() === "")) fail(`${where}: paths must be a non-empty list of path patterns`);
		// Paths are compared without a leading "./" (signals.ts normalizePath), so patterns are too.
		const patterns = (paths as string[]).map((p) => p.trim().replace(/^(\.\/)+/, ""));
		if (patterns.some((p) => p === "")) fail(`${where}: a path pattern is empty after removing "./"`);
		return keepWhy({ id: id(f.id, where), paths: patterns, minTier: tierNum(f.min_tier, `${where}.min_tier`) }, f.why);
	});

	const stepUp = list(raw.step_up, "step_up").map((r, i) => {
		const where = `step_up entry ${i + 1}`;
		if (!isObj(r)) fail(`${where} must be {id, signal, at_least}`);
		checkKeys(r, ["id", "signal", "at_least", "why"], where);
		why(r.why, where);
		if (typeof r.signal !== "string" || !(SIGNAL_NAMES as readonly string[]).includes(r.signal)) fail(`${where}: unknown signal "${String(r.signal)}" (known: ${SIGNAL_NAMES.join(", ")})`);
		return keepWhy({ id: id(r.id, where), signal: r.signal as SignalName, atLeast: num(r.at_least, `${where}.at_least`, { integer: true, min: 1 }) }, r.why);
	});

	const sdList = list(raw.step_down, "step_down");
	if (sdList.length > 1) fail("only one step_down rule is supported");
	const stepDown = sdList.length
		? (() => {
				const r = sdList[0];
				if (!isObj(r)) fail("step_down entry must be {id, calm_calls_at_least, pays_back_within_calls}");
				checkKeys(r, ["id", "calm_calls_at_least", "pays_back_within_calls", "why"], "step_down");
				why(r.why, "step_down");
				return keepWhy(
					{
						id: id(r.id, "step_down"),
						calmCallsAtLeast: num(r.calm_calls_at_least, "step_down.calm_calls_at_least", { integer: true, min: 0 }),
						paysBackWithinCalls: num(r.pays_back_within_calls, "step_down.pays_back_within_calls", { integer: true, min: 0 }),
					},
					r.why,
				);
			})()
		: null;

	const nsList = list(raw.no_switch, "no_switch");
	if (nsList.length > 1) fail("only one no_switch rule is supported");
	const minGap = nsList.length
		? (() => {
				const r = nsList[0];
				if (!isObj(r)) fail("no_switch entry must be {id, min_calls_between_switches}");
				checkKeys(r, ["id", "min_calls_between_switches", "why"], "no_switch");
				why(r.why, "no_switch");
				return keepWhy({ id: id(r.id, "no_switch"), minCallsBetweenSwitches: num(r.min_calls_between_switches, "no_switch.min_calls_between_switches", { integer: true, min: 0 }) }, r.why);
			})()
		: null;

	const delegate = (() => {
		if (raw.delegate === undefined || raw.delegate === null) return null;
		const r = raw.delegate;
		if (!isObj(r)) fail("delegate must be {id, max_per_task, timeout_seconds, tiers}");
		checkKeys(r, ["id", "max_per_task", "timeout_seconds", "tiers", "why"], "delegate");
		why(r.why, "delegate");
		if (!isObj(r.tiers)) fail("delegate.tiers must give a tier for search, review and edit");
		checkKeys(r.tiers, [...DELEGATE_KINDS], "delegate.tiers");
		const kinds = r.tiers;
		const byKind = Object.fromEntries(DELEGATE_KINDS.map((k) => [k, tierNum(kinds[k], `delegate.tiers.${k}`)])) as Record<DelegateKind, number>;
		return keepWhy(
			{
				id: id(r.id, "delegate"),
				maxPerTask: num(r.max_per_task, "delegate.max_per_task", { integer: true, min: 0 }),
				timeoutSeconds: num(r.timeout_seconds, "delegate.timeout_seconds", { min: 1 }),
				byKind,
			},
			r.why,
		);
	})();

	const parsed: Policy = {
		version: String(raw.version),
		tiers,
		startTier: tierNum(raw.start_tier, "start_tier"),
		costCeilingPerTaskUsd: num(raw.cost_ceiling_per_task_usd, "cost_ceiling_per_task_usd", { min: 0 }),
		latencyTargetSeconds: (() => {
			const v = num(raw.latency_target_seconds, "latency_target_seconds", { min: 0 });
			if (v === 0) fail("latency_target_seconds must be more than 0");
			return v;
		})(),
		signalWindowCalls: num(raw.signal_window_calls, "signal_window_calls", { integer: true, min: 1 }),
		engine: {
			name: engineName as Policy["engine"]["name"],
			minConfidence: num(raw.engine.min_confidence, "engine.min_confidence", { min: 0, max: 1 }),
			...(typeof raw.engine.model === "string" ? { model: raw.engine.model } : {}),
		},
		floors,
		stepUp,
		stepDown,
		minGap,
		delegate,
		why: whyById,
	};
	// Checked last, so a file with other mistakes reports those first. A policy without floors would let
	// payments and login work run on any tier, silently (interim scenario S1, KNOWN_GAPS G9): refused, so
	// Pi stops at start-up instead.
	if (!parsed.floors.length) fail("floors: the policy has no floors; at least one minimum tier for sensitive paths is required");
	return parsed;
}

/** Highest price accepted, $ per 1M tokens (today's dearest models are below $200). Together with
 * MAX_TOKENS in cost.ts this keeps every cost finite. */
export const MAX_PRICE_PER_M = 100_000;
const PRICE_KEYS = ["input", "output", "cache_read", "cache_write_multiplier", "cache_ttl_seconds", "min_cache_tokens", "effort_change_resets_cache", "uncached_tail_tokens", "sources", "assumed", "observed"];

export function parsePrices(text: string): Record<string, ModelPrice> {
	const raw = readYaml(text, "the prices file");
	if (!isObj(raw)) fail("the prices file must be a set of settings");
	checkKeys(raw, ["models"], "prices");
	if (!isObj(raw.models)) fail("the prices file needs a 'models' section");
	const out: Record<string, ModelPrice> = Object.create(null);
	for (const [model, p] of Object.entries(raw.models)) {
		if (!MODEL_ID.test(model)) fail(`prices: model "${model}" must be "provider/id"`);
		if (!isObj(p)) fail(`prices: ${model} must be a set of settings`);
		checkKeys(p, PRICE_KEYS, `prices: ${model}`);
		if (typeof p.effort_change_resets_cache !== "boolean") fail(`prices: ${model}.effort_change_resets_cache must be true or false`);
		for (const k of ["sources", "assumed", "observed"]) if (p[k] !== undefined && typeof p[k] !== "string") fail(`prices: ${model}.${k} must be text`);
		const nn = (k: string, max: number, dflt?: number) => num(p[k] ?? dflt, `prices: ${model}.${k}`, { min: 0, max });
		out[model] = {
			input: nn("input", MAX_PRICE_PER_M),
			output: nn("output", MAX_PRICE_PER_M),
			cacheRead: nn("cache_read", MAX_PRICE_PER_M),
			cacheWriteMultiplier: nn("cache_write_multiplier", 100),
			cacheTtlSeconds: nn("cache_ttl_seconds", Number.MAX_SAFE_INTEGER),
			minCacheTokens: nn("min_cache_tokens", Number.MAX_SAFE_INTEGER, 0),
			effortChangeResetsCache: p.effort_change_resets_cache,
			uncachedTailTokens: nn("uncached_tail_tokens", Number.MAX_SAFE_INTEGER, 0),
		};
	}
	return out;
}

/** Load and cross-check both files: every model the policy names must have a price. */
export function loadPolicy(policyPath: string, pricesPath: string): { policy: Policy; prices: Record<string, ModelPrice> } {
	const read = (p: string) => {
		try {
			return readFileSync(p, "utf8");
		} catch (e) {
			fail(`cannot read ${p}: ${(e as Error).message}`);
		}
	};
	const policy = parsePolicy(read(policyPath));
	const prices = parsePrices(read(pricesPath));
	for (const t of policy.tiers) if (!Object.hasOwn(prices, t.model)) fail(`no price for ${t.model} in ${pricesPath}`);
	return { policy, prices };
}

// ---------- paths ----------

/**
 * Minimal glob: `**` matches any number of whole folders, `*` anything inside one name, `?` one
 * character. A `**` followed by `/` must end at a folder boundary, so the pattern for auth folders
 * matches src/auth/x.py but not src/oauth/x.py.
 */
export function globToRegExp(glob: string): RegExp {
	let re = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === "*" && glob[i + 1] === "*") {
			i++;
			if (glob[i + 1] === "/") {
				re += "(?:.*/)?"; // zero or more whole folders
				i++;
			} else re += ".*"; // trailing `**`: everything below
		} else if (c === "*") re += "[^/]*";
		else if (c === "?") re += "[^/]";
		else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${re}$`);
}

const MAX_PATH = 4096;

/** Highest floor that applies to the paths the session named, and the rules that set it. A path
 * is also tried as a folder (`payments` as `payments/`), because Pi's tools name folders without a
 * trailing slash. */
export function floorFor(policy: Policy, paths: readonly string[]): { minTier: number; ids: string[] } {
	let minTier = 1;
	const ids: string[] = [];
	for (const f of policy.floors) {
		const res = f.paths.map(globToRegExp);
		const hit = paths.some((raw) => {
			if (typeof raw !== "string" || !raw) return false;
			// No real path is longer than PATH_MAX (4096); the cut keeps the leading folders, which
			// are what floors match, and bounds the glob matching time.
			const p = raw.length > MAX_PATH ? raw.slice(0, MAX_PATH) : raw;
			const rel = p.replace(/^(\.\/)+/, "");
			const forms = [p, rel, p.endsWith("/") ? p : `${p}/`, rel.endsWith("/") ? rel : `${rel}/`];
			return forms.some((x) => res.some((r) => r.test(x)));
		});
		if (hit) {
			ids.push(f.id);
			minTier = Math.max(minTier, f.minTier);
		}
	}
	return { minTier, ids };
}

// ---------- the decision ----------

/** Value of callsSinceSwitch before any switch (state is JSON, so no Infinity). */
export const NEVER_SWITCHED = 1_000_000;

const finiteOr = (v: unknown, dflt: number): number => (typeof v === "number" && Number.isFinite(v) ? v : dflt);

/** Reads saved state defensively: anything missing or broken gets a safe default. A state whose
 * tier is not a number at all is unusable (we don't know the model in use): start over. */
function readState(raw: unknown, top: number): { state: RouterState | null; problems: string[] } {
	if (raw === null || raw === undefined) return { state: null, problems: [] };
	if (!isObj(raw) || typeof raw.tier !== "number" || !Number.isFinite(raw.tier)) {
		return { state: null, problems: [BUILT_IN_RULES.stateInvalid] };
	}
	const int = (v: unknown, min: number, max: number, dflt: number) => Math.min(max, Math.max(min, Math.round(finiteOr(v, dflt))));
	return {
		state: {
			tier: raw.tier,
			calmCalls: int(raw.calmCalls, 0, NEVER_SWITCHED, 0),
			callsSinceSwitch: int(raw.callsSinceSwitch, 0, NEVER_SWITCHED, NEVER_SWITCHED),
			floorTier: int(raw.floorTier, 1, top, 1),
			floorIds: Array.isArray(raw.floorIds) ? raw.floorIds.filter((x): x is string => typeof x === "string") : [],
			costSoFarUsd: Math.max(0, finiteOr(raw.costSoFarUsd, 0)),
			costCountedThrough: finiteOr(raw.costCountedThrough, -1),
			stepUpAt: finiteOr(raw.stepUpAt, -1),
		},
		problems: [],
	};
}

export function decide(args: {
	policy: Policy;
	prices: Record<string, ModelPrice>;
	/** The state Pi gives back (whatever was stored last; may be null, old or damaged). */
	state: unknown;
	features: SessionFeatures;
	/** The engine's advice; null if the engine failed (index.ts catches its errors). */
	advice: EngineAdvice | null;
	/** Money the task spent outside its own messages so far (sub-task helpers, engine calls), at the
	 * prices they were billed. Counts toward the cost ceiling (KNOWN_GAPS G13). */
	otherSpendUsd?: number;
}): Decision {
	const { policy, prices } = args;
	const features: Partial<SessionFeatures> = isObj(args.features) ? args.features : {};
	const top = policy.tiers.length;
	const clamp = (t: number) => Math.min(top, Math.max(1, Math.round(t)));
	const choiceOf = (t: number) => policy.tiers[t - 1];
	const fired: string[] = [];

	const { state, problems } = readState(args.state, top);
	fired.push(...problems);
	const firstCall = state === null;

	// A saved tier the policy no longer has (policy edited, old session resumed) moves to the nearest
	// existing tier. The model really changes then, so it counts as a switch.
	let base = state ? state.tier : policy.startTier;
	let forcedSwitch = false;
	if (state && (!Number.isInteger(base) || base < 1 || base > top)) {
		base = clamp(base);
		forcedSwitch = true;
		fired.push(BUILT_IN_RULES.stateTierOutOfRange);
	}

	// Floors and money spent are remembered: after Pi compacts the conversation, the messages that
	// named a path or held a call's usage are gone, but the floor and the money spent stay.
	const seen = floorFor(policy, Array.isArray(features.touchedPaths) ? features.touchedPaths : []);
	const floorTier = Math.max(seen.minTier, state?.floorTier ?? 1);
	const floorIds = [...new Set([...(state?.floorIds ?? []), ...seen.ids])];
	// The floor rules that hold the tier above `t` (all remembered ones, if the policy no longer
	// knows them: then we cannot tell which).
	const floorsAbove = (t: number) => {
		const known = policy.floors.filter((f) => floorIds.includes(f.id) && f.minTier > t).map((f) => f.id);
		return known.length ? known : floorIds;
	};
	const countedThrough = state?.costCountedThrough ?? -1;
	let costSoFarUsd = state?.costSoFarUsd ?? 0;
	let costCountedThrough = countedThrough;
	for (const c of Array.isArray(features.calls) ? features.calls : []) {
		if (!isObj(c) || typeof c.at !== "number" || !Number.isFinite(c.at) || c.at <= countedThrough) continue;
		const usd = listCostUsd(c, prices);
		if (Number.isFinite(usd) && usd > 0) costSoFarUsd += usd;
		costCountedThrough = Math.max(costCountedThrough, c.at);
	}
	if (!Number.isFinite(costSoFarUsd)) costSoFarUsd = Number.MAX_VALUE; // cannot happen with capped inputs; never NaN/Infinity in state

	let target = base;

	// 1. Engine advice, if usable and confident enough. Copied field by field, so the trace holds
	//    plain JSON whatever the engine returned.
	const a: unknown = args.advice;
	const advice: EngineAdvice | null =
		isObj(a) && typeof a.tier === "number" && Number.isFinite(a.tier) && typeof a.confidence === "number" && a.confidence >= 0 && a.confidence <= 1
			? { tier: a.tier, confidence: a.confidence, reason: typeof a.reason === "string" ? a.reason : "" }
			: null;
	if (advice === null) {
		fired.push(BUILT_IN_RULES.engineInvalid);
	} else if (advice.confidence >= policy.engine.minConfidence) {
		if (clamp(advice.tier) !== target) {
			target = clamp(advice.tier);
			fired.push(BUILT_IN_RULES.engineAdvice);
		}
	} else if (clamp(advice.tier) !== target) {
		fired.push(BUILT_IN_RULES.engineLowConfidence);
	}

	// 2. Step-up on NEW evidence: only events after the last step-up count, so the same failures
	//    raise the tier once. (Events are timestamps; see types.ts.)
	const stepUpAt = state?.stepUpAt ?? -1;
	const evidence = (isObj(features.evidence) ? features.evidence : {}) as Partial<SessionFeatures["evidence"]>;
	const ups = policy.stepUp.filter((r) => signalValue(evidence[r.signal], stepUpAt) >= r.atLeast);
	const troubled = ups.length > 0;
	if (troubled) {
		fired.push(...ups.map((r) => r.id));
		target = Math.max(target, clamp(base + 1));
	}

	// 3. Step-down (not on the first call: there is no cache to lose yet): at most one tier, only in
	//    a calm session, only if the switch pays back in time, never below a floor.
	const calmCalls = state?.calmCalls ?? 0;
	const sd = policy.stepDown;
	const calmEnough = sd !== null && !troubled && calmCalls >= sd.calmCallsAtLeast;
	let considered: Decision["considered"] = null;
	const estimate = (from: number, to: number) =>
		estimateSwitch({
			prefixTokens: finiteOr(features.prefixTokens, 0),
			newTokens: finiteOr(features.newTokens, 0),
			expectedOutputTokens: finiteOr(features.avgOutputTokens, 0),
			// Missing or broken = unknown gap: priced as a cold cache, the "first call" case.
			secondsSinceLastCall: typeof features.secondsSinceLastCall === "number" && Number.isFinite(features.secondsSinceLastCall) ? features.secondsSinceLastCall : null,
			compactedSinceLastCall: features.compactedSinceLastCall === true,
			current: choiceOf(from),
			candidate: choiceOf(to),
			prices,
			candidateLastCall: isObj(features.lastCallByModel) ? (features.lastCallByModel[choiceOf(to).model] ?? null) : null,
		});
	if (!firstCall && base > 1 && (target < base || (calmEnough && target === base))) {
		const down = base - 1;
		const est = estimate(base, down);
		considered = { tier: down, choice: choiceOf(down), estimate: est };
		const pays = sd !== null && est.paybackCalls !== "never" && est.paybackCalls <= sd.paysBackWithinCalls;
		target = base;
		if (sd === null) fired.push(BUILT_IN_RULES.noStepDownRule);
		else if (down < floorTier) fired.push(`${sd.id}:BLOCKED`, ...floorsAbove(down));
		else if (calmEnough && pays) {
			target = down;
			fired.push(sd.id);
		} else fired.push(`${sd.id}:BLOCKED`);
	}

	// 4. No-switch: not too soon after the last switch.
	const sinceSwitch = state?.callsSinceSwitch ?? NEVER_SWITCHED;
	let heldByGap = false;
	if (!firstCall && target !== base && policy.minGap && sinceSwitch < policy.minGap.minCallsBetweenSwitches) {
		fired.push(policy.minGap.id);
		target = base;
		heldByGap = true;
	}

	// 5. Cost ceiling: once the budget is spent, no more stepping up. The task's own calls plus what
	//    its sub-tasks and engine calls cost.
	const otherSpendUsd = finiteOr(args.otherSpendUsd, 0) > 0 ? finiteOr(args.otherSpendUsd, 0) : 0;
	if (target > base && costSoFarUsd + otherSpendUsd >= policy.costCeilingPerTaskUsd) {
		fired.push(BUILT_IN_RULES.costCeiling);
		target = base;
	}

	// 6. Floors, last: nothing above can leave us below them.
	if (target < floorTier) {
		fired.push(...floorsAbove(target));
		target = floorTier;
	}

	// START-TIER only when the first call really runs on start_tier (not moved by advice or a floor).
	if (firstCall && target === policy.startTier) fired.push(BUILT_IN_RULES.startTier);

	if (!firstCall && target !== base) considered = { tier: target, choice: choiceOf(target), estimate: estimate(base, target) };
	const switched = !firstCall && (target !== base || forcedSwitch);
	// Stay vs switch, priced on every call, so any decision in the trace shows what staying would have cost.
	const estimates: Decision["estimates"] = [];
	if (!firstCall) for (let t = 1; t <= top; t++) if (t !== base) estimates.push({ tier: t, choice: choiceOf(t), estimate: estimate(base, t) });

	// Evidence that raised the tier (or could not, because the tier is at the top, the budget is
	// spent or a floor already applies) is used up. Evidence held back by the min-gap rule is kept,
	// so the step-up happens once the gap has passed.
	// "Used up" = every event up to the newest one seen (latestAt, or the newest event if latestAt
	// is missing), so a missing latestAt cannot make the same evidence step up on every call.
	let newestEvent = finiteOr(features.latestAt, -1);
	for (const name of SIGNAL_NAMES) {
		const groups = (evidence as Record<string, unknown>)[name];
		if (!Array.isArray(groups)) continue;
		for (const g of groups) if (Array.isArray(g)) for (const t of g) if (typeof t === "number" && Number.isFinite(t) && t > newestEvent) newestEvent = t;
	}
	const nextStepUpAt = troubled && !heldByGap ? Math.max(stepUpAt, newestEvent) : stepUpAt;

	return {
		policyVersion: policy.version,
		engine: policy.engine.name,
		advice,
		fromTier: firstCall ? null : base,
		tier: target,
		choice: choiceOf(target),
		switched,
		rulesFired: [...new Set(fired)],
		considered,
		estimates,
		costSoFarUsd,
		otherSpendUsd,
		floorTier,
		nextState: {
			tier: target,
			// Calm calls count from the last trouble or switch, whichever came later, so each tier
			// must prove itself calm before the next step down.
			calmCalls: troubled || switched ? 0 : Math.min(calmCalls + 1, NEVER_SWITCHED),
			callsSinceSwitch: switched ? 0 : Math.min(sinceSwitch + 1, NEVER_SWITCHED),
			floorTier,
			floorIds,
			costSoFarUsd,
			costCountedThrough,
			stepUpAt: nextStepUpAt,
		},
	};
}
