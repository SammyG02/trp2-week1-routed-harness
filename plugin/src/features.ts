// Turns the messages Pi is about to send into SessionFeatures, the input of the engine and the
// policy. Pure: no clock, no Pi objects. index.ts passes in "now" and the messages.
//
// What each cache field means (see cost.ts for how they are priced):
// - prefixTokens: the size of the previous request (input + cache reads + cache writes, as Pi
//   reports it). The provider can have this much cached if we stay on the same model.
// - newTokens: what was added since then and cannot be a cache hit on this call: the previous
//   answer (its output tokens) plus the text of the messages after it, estimated at 4 characters a
//   token (an estimate: no tokenizer is available for every provider in the pool).
// - compactedSinceLastCall: Pi compacted the conversation since the last answer, so the next request
//   starts with a cold cache. Pi puts the compactionSummary message FIRST and keeps the most recent
//   messages after it, answers included, so the test is the summary's timestamp (later than the last
//   answer's), not its position. Seen in experiments/compaction/: the first call after each compaction
//   read 0 and 1,672 of ~9,500 prompt tokens from cache.

import { computeSignals, type PiMessageLike } from "./signals.ts";
import type { RecentSteps, SessionFeatures } from "./types.ts";

const CHARS_PER_TOKEN = 4;

/** Pi 1.8.0 hands the router `convertToLlm(messages)`, where a compaction summary is a user message
 * starting with this text (pi-coding-agent dist/core/messages.js, COMPACTION_SUMMARY_PREFIX). */
export const COMPACTION_SUMMARY_PREFIX = "The conversation history before this point was compacted into the following summary:";

/** A compaction summary, as Pi stores it (role compactionSummary) or as the router receives it. */
export function isCompactionSummary(m: unknown): boolean {
	if (!isObj(m)) return false;
	if (m.role === "compactionSummary") return true;
	if (m.role !== "user") return false;
	const c = m.content;
	const first = typeof c === "string" ? c : Array.isArray(c) && isObj(c[0]) && typeof c[0].text === "string" ? c[0].text : "";
	return first.startsWith(COMPACTION_SUMMARY_PREFIX);
}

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

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((b) => isObj(b) && b.type === "text" && typeof b.text === "string")
		.map((b) => (b as { text: string }).text)
		.join("\n");
}

function actionsOf(m: PiMessageLike): { id: string; text: string }[] {
	if (!Array.isArray(m.content)) return [];
	return m.content
		.filter((b): b is Record<string, unknown> => isObj(b) && b.type === "toolCall")
		.map((b) => ({ id: String(b.id ?? ""), text: clip(`${String(b.name ?? "?")}: ${JSON.stringify(b.arguments ?? {})}`, 300) }));
}

/** The latest steps for engines: the last answer's tool calls and their results, the answer before. */
export function recentSteps(msgs: readonly PiMessageLike[]): RecentSteps {
	const answers: number[] = [];
	msgs.forEach((m, i) => {
		if (isObj(m) && m.role === "assistant") answers.push(i);
	});
	const last = answers.length ? answers[answers.length - 1] : -1;
	const prev = answers.length > 1 ? answers[answers.length - 2] : -1;
	if (last < 0) return { lastActions: [], lastResults: [], previousActions: [], lastNote: "" };
	const lastActions = actionsOf(msgs[last]);
	const ids = new Set(lastActions.map((a) => a.id));
	const lastResults = msgs
		.slice(last + 1)
		.filter((m) => isObj(m) && m.role === "toolResult" && ids.has(String(m.toolCallId ?? "")))
		.map((m) => ({ text: clip(textOf(m.content), 600), isError: m.isError === true }));
	return {
		lastActions: lastActions.map((a) => a.text),
		lastResults,
		previousActions: prev >= 0 ? actionsOf(msgs[prev]).map((a) => a.text) : [],
		lastNote: clip(textOf(msgs[last].content), 300),
	};
}

/**
 * What a switch to `toModel` loses, for the trace: the prefix the old model had warm in its cache
 * (the new model reads none of it), and the thinking blocks of other models, which Pi does not send
 * to the new model. Tool calls, tool results and visible text are kept.
 */
export function switchLosses(
	f: Pick<SessionFeatures, "prefixTokens" | "thinkingByModel">,
	toModel: string,
	estimate: { cacheWarm: boolean; coldReason: string | null } | null,
): { warmCacheTokensLost: number; cacheColdAnyway: string | null; thinkingBlocksNotSent: number; thinkingCharsNotSent: number } {
	let blocks = 0;
	let chars = 0;
	for (const [who, t] of Object.entries(f.thinkingByModel ?? {})) {
		if (who === toModel) continue;
		blocks += t.blocks;
		chars += t.chars;
	}
	const warm = estimate?.cacheWarm === true;
	return {
		warmCacheTokensLost: warm ? nonNeg(f.prefixTokens) : 0,
		cacheColdAnyway: warm ? null : (estimate?.coldReason ?? "unknown"),
		thinkingBlocksNotSent: blocks,
		thinkingCharsNotSent: chars,
	};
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
		for (const m of msgs.slice(lastAssistant + 1)) newTokens += Math.ceil(messageChars(m) / CHARS_PER_TOKEN);
	} else {
		for (const m of msgs) newTokens += Math.ceil(messageChars(m) / CHARS_PER_TOKEN);
	}
	const tsOf = (m: unknown): number | null => {
		if (!isObj(m)) return null;
		const t = typeof m.timestamp === "number" ? m.timestamp : Date.parse(String(m.timestamp));
		return Number.isFinite(t) ? t : null;
	};
	const lastAnswerAt = lastAssistant >= 0 ? tsOf(msgs[lastAssistant]) : null;
	// The answer before the last one: a summary newer than it but older than the last answer means Pi
	// compacted between the two, i.e. just before the LAST call. Pi 1.8.0 routes a call before it decides
	// to compact (experiments/compaction/run-5: route at 16:08:14.754, summary 16:08:20.788, the call sent
	// with the compacted context), so that call was priced on the old context; this marks it afterwards.
	let prevAnswerAt: number | null = null;
	for (let i = lastAssistant - 1; i >= 0; i--) {
		if (isObj(msgs[i]) && msgs[i].role === "assistant") {
			prevAnswerAt = tsOf(msgs[i]);
			break;
		}
	}
	let compactedBeforeLastCall = false;
	msgs.forEach((m, i) => {
		if (!isCompactionSummary(m)) return;
		const t = tsOf(m);
		if (i > lastAssistant || (t !== null && lastAnswerAt !== null && t > lastAnswerAt)) compacted = true;
		else if (t !== null && lastAnswerAt !== null && t <= lastAnswerAt && (prevAnswerAt === null || t > prevAnswerAt)) compactedBeforeLastCall = true;
	});
	if (compacted) {
		// After compaction nothing of the old request is reused: everything is new.
		newTokens = msgs.reduce((s, m) => s + Math.ceil(messageChars(m) / CHARS_PER_TOKEN), 0);
		prefixTokens = 0;
	}

	const seconds = sig.lastCallAt === null ? null : Math.max(0, (opts.nowMs - sig.lastCallAt) / 1000);

	// Each model's last call after the last compaction (a compaction replaces the conversation, so no
	// earlier prompt is a prefix of the next one any more).
	let lastCompactionAt = -Infinity;
	for (const m of msgs) {
		if (isCompactionSummary(m)) {
			const t = typeof m.timestamp === "number" ? m.timestamp : Date.parse(String(m.timestamp));
			lastCompactionAt = Math.max(lastCompactionAt, Number.isFinite(t) ? t : Infinity);
		}
	}
	const lastCallByModel: Record<string, { secondsAgo: number; promptTokens: number }> = {};
	for (const c of sig.calls) {
		if (!(c.at > lastCompactionAt)) continue;
		const prompt = nonNeg(c.input) + nonNeg(c.cacheRead) + nonNeg(c.cacheWrite);
		if (prompt <= 0) continue; // a call that failed sent nothing the provider could cache
		lastCallByModel[c.model] = { secondsAgo: Math.max(0, (opts.nowMs - c.at) / 1000), promptTokens: prompt };
	}

	const thinkingByModel: Record<string, { blocks: number; chars: number }> = {};
	for (const m of msgs) {
		if (!isObj(m) || m.role !== "assistant" || !Array.isArray(m.content)) continue;
		const who = `${String(m.provider ?? "?")}/${String(m.model ?? "?")}`;
		for (const b of m.content) {
			if (!isObj(b) || b.type !== "thinking") continue;
			const t = (thinkingByModel[who] ??= { blocks: 0, chars: 0 });
			t.blocks += 1;
			t.chars += typeof b.thinking === "string" ? b.thinking.length : 0;
		}
	}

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
		compactedBeforeLastCall,
		latestAt: sig.latestAt,
		calls: sig.calls,
		steps: recentSteps(msgs),
		thinkingByModel,
		lastCallByModel,
	};
}
