// Engine 1: "rules". Uses no AI model at all. It looks at the session features and suggests a tier
// with a confidence. It is ADVICE: the policy (policy.ts) decides. The policy moves down at most one
// tier at a time, only when the switch pays back, and applies the floors last, so nothing this
// engine says (or anything written in the task text) can push the decision below a floor.
//
// v0.1 heuristics (to be tuned on the tuning tasks, P4.7):
// - Trouble in the recent window (failures, repeated edits to one file) -> top tier, fairly sure.
// - First call: a task that mentions hard kinds of work -> top tier; otherwise the middle tier.
// - Calm, progressing session after the first few calls -> cheapest tier.
// The engine sees the whole recent window, including trouble the policy already stepped up for;
// the policy's step-up rules are the ones that count only NEW evidence.

import { signalValue } from "../signals.ts";
import type { Engine, EngineAdvice, SessionFeatures } from "../types.ts";

const HARD_WORDS = /\b(race|concurren\w*|deadlock|thread\w*|async|memory leak|segfault|security|crypt\w*|migration|refactor\w*|performance|regression)\b/i;

export function createRulesEngine(topTier: number): Engine {
	const top = Number.isInteger(topTier) && topTier >= 1 ? topTier : 1;
	const middle = Math.max(1, top - 1);
	return {
		name: "rules",
		async advise(f: SessionFeatures): Promise<EngineAdvice> {
			const ev = f.evidence;
			const failures = signalValue(ev?.failed_commands) + signalValue(ev?.failing_test_runs);
			const edits = signalValue(ev?.same_file_edits);
			const stuck = signalValue(ev?.calls_without_progress);
			if (failures >= 3 || edits >= 4) {
				return { tier: top, confidence: 0.8, reason: `trouble: ${failures} failures, ${edits} edits to one file` };
			}
			if (f.callIndex === 0) {
				if (HARD_WORDS.test(typeof f.taskText === "string" ? f.taskText : "")) {
					return { tier: top, confidence: 0.6, reason: "task text mentions a hard kind of work" };
				}
				return { tier: middle, confidence: 0.5, reason: "no strong sign either way at the start" };
			}
			if (f.callIndex >= 4 && failures === 0 && stuck <= 2) {
				return { tier: 1, confidence: 0.7, reason: "calm session making progress" };
			}
			return { tier: middle, confidence: 0.4, reason: "no strong sign either way" };
		},
	};
}
