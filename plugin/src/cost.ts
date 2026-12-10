// Switch pricing: before changing model or effort, estimate what the NEXT call costs if we stay
// and if we switch, and how many later calls it takes to earn the difference back. Also: what a
// call that already happened cost, at list prices.
//
// Why this matters: every call resends the whole conversation. The part the provider still has
// cached (the "prefix") is billed at the cheap cache-read price. A different model cannot read
// another model's cache, so the first call after a switch pays the full input price for the whole
// prompt (plus a write surcharge on providers that charge one).
//
// All costs are US dollars at list prices (policy/prices.yaml). All inputs are sanitised: a
// negative, NaN or infinite token count is treated as 0, so a bad number can never produce a NaN
// estimate (which would make every comparison false).

import type { CallUsage, ModelChoice } from "./types.ts";

/** Price and cache behaviour of one model (one entry of policy/prices.yaml). */
export interface ModelPrice {
	/** $ per 1M tokens */
	input: number;
	output: number;
	cacheRead: number;
	/** Cache write price as a multiple of the input price (1.0 = no surcharge). */
	cacheWriteMultiplier: number;
	cacheTtlSeconds: number;
	/** Prompts shorter than this are never cached (no read discount, no write surcharge). */
	minCacheTokens: number;
	effortChangeResetsCache: boolean;
	/** Tokens at the end of a cached prefix that are always billed at the input price. */
	uncachedTailTokens: number;
}

export interface CallCostInput {
	/** Tokens the current model may have cached (the previous request's size). */
	prefixTokens: number;
	/** Tokens added since the previous request (never cached on this call). */
	newTokens: number;
	expectedOutputTokens: number;
	secondsSinceLastCall: number | null;
	compactedSinceLastCall: boolean;
	current: ModelChoice;
	candidate: ModelChoice;
	prices: Record<string, ModelPrice>;
	/**
	 * The candidate model's last call in this task, if it answered one since the last compaction: how
	 * long ago and how big its prompt was. That prompt is an exact prefix of the next one (the
	 * conversation only grows, and Pi sends a model the same messages it saw before), so a switch BACK
	 * to it reads that much from its cache if it is still within its cache lifetime. Observed in tuning
	 * set 1: after a 2 -> 1 switch DeepSeek read 44,224 of 49,229 prompt tokens from cache
	 * (experiments/estimate-check/).
	 */
	candidateLastCall?: { secondsAgo: number; promptTokens: number } | null;
}

export interface SwitchEstimate {
	/** Is the current model's cache expected to still be warm? */
	cacheWarm: boolean;
	/** Why it is cold, if it is. */
	coldReason: string | null;
	/** Cost of the next call if we stay on the current model and effort. */
	stayUsd: number;
	/** Cost of the next call if we switch to the candidate. */
	switchUsd: number;
	/** Prompt tokens the candidate is expected to read from its own cache on that call. */
	switchCachedTokens: number;
	/** Cost of each later call, cache warm, on the current and on the candidate model. */
	stayWarmPerCallUsd: number;
	switchWarmPerCallUsd: number;
	/**
	 * Later calls needed for the switch to pay for itself: 0 = cheaper at once and not dearer
	 * afterwards; "never" = the candidate costs more per call once warm, so every later call loses
	 * money (even if the next call alone is cheaper, e.g. because our own cache went cold), or it
	 * costs more now and the same afterwards. A word, not Infinity, so it survives JSON in traces.
	 */
	paybackCalls: number | "never";
}

const PER_TOKEN = 1 / 1_000_000;
/** No real request comes near this; capping here keeps every product below finite limits
 * (with prices capped at MAX_PRICE_PER_M in policy.ts), so no cost can become Infinity. */
export const MAX_TOKENS = 1e12;

/** A token count that is safe to compute with: finite, not negative and capped, else 0. */
function safe(n: unknown): number {
	return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(n, MAX_TOKENS) : 0;
}

export function priceOf(prices: Record<string, ModelPrice>, model: string): ModelPrice {
	const p = Object.hasOwn(prices, model) ? prices[model] : undefined;
	if (!p) throw new Error(`No price for model "${model}" in policy/prices.yaml`);
	return p;
}

/**
 * Input cost of one request of `totalTokens`, of which `cachedTokens` (a prefix) can be read from
 * the cache. The rest is written to the cache (at the write surcharge), unless the request is too
 * short to be cached at all.
 */
export function requestInputUsd(price: ModelPrice, cachedTokens: number, totalTokens: number): number {
	const total = safe(totalTokens);
	if (total < price.minCacheTokens) return total * price.input * PER_TOKEN;
	const cached = Math.min(safe(cachedTokens), total);
	const tail = Math.min(price.uncachedTailTokens, cached);
	return ((cached - tail) * price.cacheRead + tail * price.input + (total - cached) * price.input * price.cacheWriteMultiplier) * PER_TOKEN;
}

/** Why the current model's cache would be cold for the next call, or null if it is warm. */
export function coldReason(
	price: ModelPrice,
	prefixTokens: number,
	secondsSinceLastCall: number | null,
	compactedSinceLastCall: boolean,
): string | null {
	if (secondsSinceLastCall === null || !Number.isFinite(secondsSinceLastCall)) return "first call";
	if (compactedSinceLastCall) return "compaction replaced the conversation";
	if (safe(prefixTokens) < price.minCacheTokens) return `prefix below the ${price.minCacheTokens}-token cache minimum`;
	if (secondsSinceLastCall > price.cacheTtlSeconds) {
		return `idle ${Math.round(secondsSinceLastCall)} s > cache lifetime ${price.cacheTtlSeconds} s`;
	}
	return null;
}

export function estimateSwitch(x: CallCostInput): SwitchEstimate {
	const cur = priceOf(x.prices, x.current.model);
	const cand = priceOf(x.prices, x.candidate.model);
	const prefix = safe(x.prefixTokens);
	const total = prefix + safe(x.newTokens);
	const out = safe(x.expectedOutputTokens);

	const reason = coldReason(cur, prefix, x.secondsSinceLastCall, x.compactedSinceLastCall);
	const warm = reason === null;
	const stayUsd = requestInputUsd(cur, warm ? prefix : 0, total) + out * cur.output * PER_TOKEN;

	// A different model never has our prefix cached. The same model with a different effort keeps
	// it only if the provider says effort changes don't reset the cache.
	const effortChanges = x.candidate.effort !== x.current.effort;
	const keepsCache = x.candidate.model === x.current.model && warm && !(effortChanges && cur.effortChangeResetsCache);
	// Another model has nothing of this prompt cached, unless it answered earlier in the task, recently
	// enough: then its last prompt (a prefix of this one) is still in its cache.
	let switchCachedTokens = keepsCache ? prefix : 0;
	const back = x.candidateLastCall;
	if (x.candidate.model !== x.current.model && back && Number.isFinite(back.secondsAgo) && back.secondsAgo >= 0 && back.secondsAgo <= cand.cacheTtlSeconds) {
		const t = Math.min(safe(back.promptTokens), total);
		if (t >= cand.minCacheTokens) switchCachedTokens = t;
	}
	const switchUsd = requestInputUsd(cand, switchCachedTokens, total) + out * cand.output * PER_TOKEN;

	// Steady state afterwards: each call reads the prefix from a warm cache (if long enough to be cached).
	const warmCost = (p: ModelPrice) => requestInputUsd(p, prefix >= p.minCacheTokens ? prefix : 0, total) + out * p.output * PER_TOKEN;
	const stayWarmPerCallUsd = warmCost(cur);
	const switchWarmPerCallUsd = warmCost(cand);

	const extra = switchUsd - stayUsd;
	const savingPerCall = stayWarmPerCallUsd - switchWarmPerCallUsd;
	let paybackCalls: number | "never";
	if (savingPerCall < 0 || (savingPerCall === 0 && extra > 0)) paybackCalls = "never";
	else if (extra <= 0) paybackCalls = 0;
	else paybackCalls = Math.ceil(extra / savingPerCall);

	return { cacheWarm: warm, coldReason: reason, stayUsd, switchUsd, switchCachedTokens, stayWarmPerCallUsd, switchWarmPerCallUsd, paybackCalls };
}

/**
 * What a call that already happened cost at list prices. Uses Pi's token split (`input` excludes
 * cache reads and writes). A model missing from prices.yaml falls back to Pi's own cost figure.
 */
export function listCostUsd(call: CallUsage, prices: Record<string, ModelPrice>): number {
	const p = Object.hasOwn(prices, call.model) ? prices[call.model] : undefined;
	if (!p) return safe(call.piCostUsd);
	const tokens = safe(call.input) * p.input + safe(call.cacheRead) * p.cacheRead + safe(call.cacheWrite) * p.input * p.cacheWriteMultiplier + safe(call.output) * p.output;
	return tokens * PER_TOKEN;
}
