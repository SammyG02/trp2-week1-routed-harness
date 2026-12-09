// Turns the messages Pi is about to send into SessionFeatures, the input of the engine and the
// policy. Pure: no clock, no Pi objects. index.ts passes in "now" and the messages.
//
// What each cache field means (see cost.ts for how they are priced):
// - prefixTokens: the size of the previous request (input + cache reads + cache writes, as Pi
//   reports it). The provider can have this much cached if we stay on the same model.
// - newTokens: what was added since then and cannot be a cache hit on this call: the previous
//   answer (its output tokens) plus the text of the messages after it, estimated at 4 characters a
//   token (an estimate: no tokenizer is available for every provider in the pool).
// - compactedSinceLastCall: Pi compacted the conversation after the last answer (a
//   compactionSummary message comes after it), so the next request starts with a cold cache.

import { computeSignals, type PiMessageLike } from "./signals.ts";
import type { SessionFeatures } from "./types.ts";

const CHARS_PER_TOKEN = 4;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNeg = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Characters of text a message sends to the model (text, tool calls and tool results). */
export function messageChars(m: unknown): number {
	if (!isObj(m)) return 0;
	let n = 0;
	if (typeof m.summary === "string") n += m.summary.length;
	const c = m.content;
	if (typeof c === "string") return n + c.length;
	if (!Array.isArray(c)) return n;
	for (const b of c) {
		if (!isObj(b)) continue;
		if (typeof b.text === "string") n += b.text.length;
		if (typeof b.thinking === "string") n += b.thinking.length;
		if (b.type === "toolCall") n += JSON.stringify(b.arguments ?? {}).length + String(b.name ?? "").length;
	}
	return n;
}

export function buildFeatures(messages: readonly unknown[], opts: { windowCalls: number; workspaceRoot: string | null; nowMs: number }): SessionFeatures {
	const msgs = (Array.isArray(messages) ? messages : []) as PiMessageLike[];
	const sig = computeSignals(msgs, opts.windowCalls, opts.workspaceRoot);

	let lastAssistant = -1;
	for (let i = msgs.length - 1; i >= 0; i--) {
		if (isObj(msgs[i]) && msgs[i].role === "assistant") {
			lastAssistant = i;
			break;
		}
	}

	let prefixTokens = 0;
	let newTokens = 0;
	let compacted = false;
	if (lastAssistant >= 0) {
		const u = isObj(msgs[lastAssistant].usage) ? (msgs[lastAssistant].usage as Record<string, unknown>) : {};
		prefixTokens = nonNeg(u.input) + nonNeg(u.cacheRead) + nonNeg(u.cacheWrite);
		newTokens = nonNeg(u.output);
		for (const m of msgs.slice(lastAssistant + 1)) {
			newTokens += Math.ceil(messageChars(m) / CHARS_PER_TOKEN);
			if (isObj(m) && m.role === "compactionSummary") compacted = true;
		}
	} else {
		for (const m of msgs) newTokens += Math.ceil(messageChars(m) / CHARS_PER_TOKEN);
	}
	if (compacted) {
		// After compaction nothing of the old request is reused: everything is new.
		newTokens = msgs.reduce((s, m) => s + Math.ceil(messageChars(m) / CHARS_PER_TOKEN), 0);
		prefixTokens = 0;
	}

	const seconds = sig.lastCallAt === null ? null : Math.max(0, (opts.nowMs - sig.lastCallAt) / 1000);

	return {
		callIndex: sig.callIndex,
		evidence: sig.evidence,
		touchedPaths: sig.touchedPaths,
		taskText: sig.taskText,
		prefixTokens,
		newTokens,
		avgOutputTokens: sig.avgOutputTokens,
		secondsSinceLastCall: seconds,
		compactedSinceLastCall: compacted,
		latestAt: sig.latestAt,
		calls: sig.calls,
	};
}
