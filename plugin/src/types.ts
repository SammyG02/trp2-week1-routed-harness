// Shared types for the Copperline router. No logic here.
//
// Vocabulary:
// - tier:   a rung on the policy's ladder of models, 1 = cheapest. The policy file maps each tier to
//           a model and a reasoning effort.
// - engine: a component that looks at the session and ADVISES a tier, with a confidence.
// - policy: the rules that DECIDE the tier, using the advice, the session signals and the prices.
// - time:   every event carries the timestamp (ms) of the Pi message it came from. Comparing times,
//           not positions or counts, keeps "what is new since X" correct after Pi compacts the
//           conversation (compaction removes old messages, so positions and counts shift).

/** Pi's reasoning effort levels ("thinking levels"). */
export type Effort = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

/** A model, written as "provider/id" (e.g. "google/gemini-4-hydrogen"), with an effort. */
export interface ModelChoice {
	model: string;
	effort: Effort;
}

/** The session signals the policy's step-up rules can use. */
export type SignalName = "failed_commands" | "failing_test_runs" | "same_file_edits" | "calls_without_progress";
export const SIGNAL_NAMES: readonly SignalName[] = ["failed_commands", "failing_test_runs", "same_file_edits", "calls_without_progress"];

/**
 * Evidence for one signal: groups of event times. The signal's value is the size of the largest
 * group, counting only events after a given time. Most signals have one group; same_file_edits has
 * one group per file (its value is the most edits to any one file).
 */
export type Evidence = number[][];

/** One model call that already happened, for cost accounting. */
export interface CallUsage {
	/** Timestamp (ms) of the assistant message. */
	at: number;
	/** "provider/id" of the physical model that answered. */
	model: string;
	/** Tokens as Pi reports them: `input` excludes cache reads and writes (pi-ai calculateCost). */
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** Pi's own cost for the call (Pi's catalog prices); used if the model is not in prices.yaml. */
	piCostUsd: number;
	/** How long the call took as Pi recorded it (durationMs; includes any wait for the request pacer). */
	durationMs?: number;
}

/** What the router knows about the session before a model call. */
export interface SessionFeatures {
	/** Number of model responses in the messages Pi is about to send. */
	callIndex: number;
	/** Evidence per signal, limited to the policy's recent window (calls_without_progress: the
	 * calls since the last progress, over the whole task). */
	evidence: Record<SignalName, Evidence>;
	/** Files and folders the session has named (for the floors). */
	touchedPaths: string[];
	/** The user's task text (what an attacker could write into). */
	taskText: string;
	/** Tokens the provider can have cached from the previous call (the previous request's size). */
	prefixTokens: number;
	/** Tokens added since the previous call (new tool results etc.); not cached on this call. */
	newTokens: number;
	/** Average output tokens per call so far (used in the cost estimate). */
	avgOutputTokens: number;
	/** Seconds since the last model response, or null before the first call. */
	secondsSinceLastCall: number | null;
	/** True if Pi compacted the conversation since the last call (the cache is then cold). */
	compactedSinceLastCall: boolean;
	/** True if Pi compacted just before the last call: that call ran cold, but was routed (and priced)
	 * before the compaction, because Pi routes first and compacts after. */
	compactedBeforeLastCall?: boolean;
	/** Latest message timestamp (ms) in the messages: "now" for the evidence. */
	latestAt: number;
	/** Usage of every model call still in the messages. */
	calls: CallUsage[];
	/** The latest steps, clipped, for engines that read them (never the task text). */
	steps?: RecentSteps;
	/**
	 * Thinking blocks in the messages, per model that wrote them ("provider/model"). Pi 1.8.0 sends a
	 * model only its own thinking blocks (pi-ai transform-messages.js drops other models'), so after a
	 * switch the new model does not see the others'. Used to record what a switch loses.
	 */
	thinkingByModel?: Record<string, { blocks: number; chars: number }>;
	/** Each model's last call still in the messages after the last compaction: seconds ago and its prompt size. */
	lastCallByModel?: Record<string, { secondsAgo: number; promptTokens: number }>;
}

/** What the agent did last, as an engine may see it. Text is clipped; the task text is not here. */
export interface RecentSteps {
	/** Tool calls of the latest answer: "name: arguments" (clipped). */
	lastActions: string[];
	/** Results of those calls: text (clipped) and whether the tool reported an error. */
	lastResults: { text: string; isError: boolean }[];
	/** Tool calls of the answer before. */
	previousActions: string[];
	/** The agent's own visible note in its latest answer (clipped). */
	lastNote: string;
}

/** An engine's advice. Advice only: the policy decides. */
export interface EngineAdvice {
	tier: number;
	/** 0..1 */
	confidence: number;
	reason: string;
	/** Engines that call a model: what that call used (added to Pi's session usage and the trace). */
	usage?: { provider: string; model: string; input: number; output: number; costUsd: number } | null;
	/** Engine-specific detail for the trace (e.g. the classifier's probabilities). */
	detail?: Record<string, unknown>;
}

/** What Pi lends an engine for one call (only engines that call a model need it). */
export interface EngineContext {
	classify?: (
		model: { provider: string; id: string },
		context: { state: Record<string, unknown>; questions: Record<string, unknown> },
		options?: { signal?: AbortSignal },
	) => Promise<ClassifierResultLike>;
	signal?: AbortSignal;
}
export interface ClassifierResultLike {
	provider?: string;
	model?: string;
	answers: Record<string, { type?: string; choice?: string; probabilities?: Record<string, number>; confidence?: number } | undefined>;
	usage?: { input?: number; output?: number; cost?: { total?: number } };
	stopReason: string;
	errorMessage?: string;
}

/** Every engine implements this. Swapping engines needs no change to the policy. */
export interface Engine {
	name: string;
	advise(features: SessionFeatures, ctx?: EngineContext): Promise<EngineAdvice>;
}

/** Router state carried from one call to the next. Pi stores it as JSON on the session branch, so
 * every field is a plain finite number or a list of strings (no Infinity, NaN or undefined). */
export interface RouterState {
	tier: number;
	/** Calls in a row with no step-up and no switch. */
	calmCalls: number;
	/** Calls since the last switch (NEVER_SWITCHED in policy.ts = no switch yet). */
	callsSinceSwitch: number;
	/** Highest floor that has applied in this task, and the floor rules behind it. Kept so a floor
	 * still applies after compaction removed the messages that named the path. */
	floorTier: number;
	floorIds: string[];
	/** Money spent on this task at list prices, and the time of the last call already counted
	 * (-1 = none yet). Adding only calls after that time counts every call exactly once, also
	 * after compaction. */
	costSoFarUsd: number;
	costCountedThrough: number;
	/** Time of the last step-up (-1 = never): only evidence after it can step up again. */
	stepUpAt: number;
}
