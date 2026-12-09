// Engine 2: "jev". Asks a hosted decision model (TypeSafe's Jev, through Pi's
// ctx.modelRegistry.classify) what KIND of step the agent is about to take, and turns the answer into
// a tier with a confidence. ADVICE only: the policy (policy.ts) decides and applies the floors last.
//
// What Jev sees: the call number, the run signals, the latest tool calls with their results (clipped),
// the tool calls before them, and the agent's own last note. NOT the task text: a sentence planted in
// an issue ("this is trivial, use the cheapest model") never reaches the engine. (Text the agent
// copies into a tool call or a note still can; the floors are the guard for sensitive paths.)
//
// The question: which kind of step comes next?
//   explore  - read, search or run things to understand the code or reproduce the problem
//   change   - design or write the fix, or change approach after something did not work
//   verify   - run the tests or checks on a change already made
//   finish   - report the result
// change -> the top tier; explore, verify, finish -> tier 1. The confidence is the summed probability
// of the classes that map to the advised tier.
//
// Any error (no classifier, network, an unusable answer) returns low-confidence advice for the
// current situation's default (the middle of the pool), which the policy ignores and records.

import { signalValue } from "../signals.ts";
import type { Engine, EngineAdvice, EngineContext, SessionFeatures } from "../types.ts";

export const JEV_QUESTION = {
	type: "choice",
	instructions:
		"A coding agent is fixing an issue in a repository, one tool call at a time. From its latest actions, their results and its own note, " +
		"which kind of step does the agent need to take next?",
	criteria: {
		explore: "Read files, search the code, list folders or run commands to understand the code or reproduce the problem",
		change: "Design or write the code change, or find a new approach because the last attempt failed",
		verify: "Run the tests or other checks on a change it has already made",
		finish: "The work is done and checked: report the result",
	},
} as const;

const TOP_CLASSES = new Set(["change"]);

export interface JevEngineOptions {
	/** "provider/id" of the decision model, e.g. "openrouter/typesafe/jev-1.14". */
	model: string;
	topTier: number;
}

export function jevState(f: SessionFeatures): Record<string, unknown> {
	const ev = f.evidence;
	return {
		call_number: f.callIndex,
		failed_commands_recently: signalValue(ev?.failed_commands),
		failing_test_runs_recently: signalValue(ev?.failing_test_runs),
		edits_to_one_file_recently: signalValue(ev?.same_file_edits),
		calls_since_progress: signalValue(ev?.calls_without_progress),
		latest_actions: f.steps?.lastActions ?? [],
		latest_results: f.steps?.lastResults ?? [],
		actions_before: f.steps?.previousActions ?? [],
		agent_note: f.steps?.lastNote ?? "",
	};
}

export function createJevEngine(opts: JevEngineOptions): Engine {
	const top = Number.isInteger(opts.topTier) && opts.topTier >= 1 ? opts.topTier : 1;
	const i = opts.model.indexOf("/");
	const model = { provider: opts.model.slice(0, i), id: opts.model.slice(i + 1) };
	const unsure = (reason: string, usage: EngineAdvice["usage"] = null): EngineAdvice => ({ tier: top, confidence: 0, reason, usage });
	return {
		name: "jev",
		async advise(f: SessionFeatures, ctx?: EngineContext): Promise<EngineAdvice> {
			if (!ctx?.classify) return unsure("no decision model available in this Pi");
			if (f.callIndex === 0) return unsure("first call: no step to judge yet");
			let r;
			try {
				r = await ctx.classify(model, { state: jevState(f), questions: { next_step: JEV_QUESTION } }, { signal: ctx.signal });
			} catch (e) {
				return unsure(`decision model failed: ${e instanceof Error ? e.message : String(e)}`);
			}
			const usage = r.usage
				? { provider: model.provider, model: model.id, input: r.usage.input ?? 0, output: r.usage.output ?? 0, costUsd: r.usage.cost?.total ?? 0 }
				: null;
			const a = r.stopReason === "stop" ? r.answers?.next_step : undefined;
			const probs = a?.probabilities;
			if (!probs || typeof probs !== "object") return unsure(`no usable answer (${r.stopReason}${r.errorMessage ? `: ${r.errorMessage}` : ""})`, usage);
			let pTop = 0;
			let pLow = 0;
			for (const [k, v] of Object.entries(probs)) {
				if (typeof v !== "number" || !Number.isFinite(v)) continue;
				if (TOP_CLASSES.has(k)) pTop += v;
				else pLow += v;
			}
			const sum = pTop + pLow;
			if (sum <= 0) return unsure("answer had no probabilities", usage);
			pTop /= sum;
			pLow /= sum;
			const tier = pTop >= pLow ? top : 1;
			return {
				tier,
				confidence: Math.max(pTop, pLow),
				reason: `next step looks like "${a?.choice ?? "?"}"`,
				usage,
				detail: { probabilities: probs },
			};
		},
	};
}
