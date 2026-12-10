// The Pi extension: connects the router core (policy.ts, engines, signals, cost) to Pi 1.8.0.
//
// It registers the virtual model `copperline/auto`. Pi calls `route()` before EVERY model request
// made with it (docs/virtual-models.md), so the model can change between any two calls of a task.
// For each request:
//   user / continuation -> features from the messages -> engine advice -> policy decides -> model
//   retry               -> the model that just failed (same request; keeps its cache)
//   direct              -> (compaction summaries etc.) the model in use, else tier 1; no state
// Every decision is appended to a trace file (one JSON object per line), and `/route` shows the
// latest one as a receipt. `/route off` turns routing off: every call then stays on the model in
// use (plain Pi behaviour); `/route on` turns it back on.
//
// Settings (environment variables, all optional):
//   COPPERLINE_POLICY      policy file   (default: ../../policy/copperline.policy.yaml from this file)
//   COPPERLINE_PRICES      prices file   (default: ../../policy/prices.yaml)
//   COPPERLINE_TRACE_DIR   trace folder  (default: ~/.copperline/traces). Never the task's folder:
//                          a trace there would end up in the code the benchmark grades.
//   COPPERLINE_OFF=1       start with routing off.

import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJevEngine } from "./engines/jev.ts";
import { createRulesEngine } from "./engines/rules.ts";
import { listCostUsd } from "./cost.ts";
import { childArgs, routeDelegate, runChild } from "./delegate.ts";
import { buildFeatures, isCompactionSummary, switchLosses } from "./features.ts";
import { explainDecision, receiptText, taskReceipt } from "./receipt.ts";
import { decide, DELEGATE_KINDS, loadPolicy, type Decision, type DelegateKind, type Policy } from "./policy.ts";
import { signalValue } from "./signals.ts";
import { SIGNAL_NAMES, type CallUsage, type Engine, type EngineAdvice, type EngineContext, type ModelChoice, type SessionFeatures } from "./types.ts";

export const PLUGIN_VERSION = "0.3.1";
export const PROVIDER = "copperline";
export const MODEL_ID = "auto";

// ---- the parts of Pi's extension API we use (Pi 1.8.0, dist/core/virtual-models.d.ts) ----
interface PiModel {
	provider: string;
	id: string;
}
interface RouteRequest {
	reason: "user" | "continuation" | "retry" | "direct";
	signal?: AbortSignal;
	previous?: { model: PiModel; thinkingLevel?: string };
	failed?: { model: PiModel; thinkingLevel?: string; message?: { stopReason?: string; errorMessage?: string } };
	state?: unknown;
	messages: readonly unknown[];
}
interface RouteContext {
	cwd?: string;
	modelRegistry: {
		find(provider: string, id: string): PiModel | undefined;
		/** Pi 1.8.0: ask a decision model (type "classifier"); used by the jev engine. */
		classify?: (model: unknown, context: unknown, options?: unknown) => ReturnType<NonNullable<EngineContext["classify"]>>;
		/** Pi 1.8.0: a catalog entry of a non-chat type; classify() needs the classifier's own entry. */
		findOfType?(type: string, provider: string, id: string): unknown;
	};
	sessionManager?: { getSessionId?(): string | undefined; getEntries?(): readonly unknown[] };
}
interface CommandContext {
	ui: { notify(text: string, level: "info" | "warning" | "error"): void };
}
export interface PiLike {
	registerVirtualModel(def: {
		provider: string;
		id: string;
		name: string;
		thinkingLevels?: readonly string[];
		route(request: RouteRequest, ctx: RouteContext): Promise<{ model: PiModel; thinkingLevel: string; state?: unknown }>;
	}): void;
	registerCommand(name: string, def: { description?: string; handler(args: string, ctx: CommandContext): Promise<void> | void }): void;
	registerTool?(def: {
		name: string;
		label: string;
		description: string;
		parameters: unknown;
		execute(toolCallId: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: RouteContext): Promise<{ content: { type: "text"; text: string }[]; details: unknown; isError?: boolean }>;
	}): void;
	/** Pi 1.8.0: add usage the session's own messages do not carry (the engine's decision-model calls). */
	appendUsage?(record: { kind: string; provider: string; model: string; usage: unknown; note?: string }): void;
	/** Pi's event bus; used for `agent_settled` (the task is over and Pi is idle). */
	on?(event: string, handler: (event: unknown, ctx: RouteContext & Partial<CommandContext>) => unknown): void;
}

// ---- trace ----
export function traceDir(): string {
	return process.env.COPPERLINE_TRACE_DIR || join(homedir(), ".copperline", "traces");
}
function writeTrace(sessionId: string, record: Record<string, unknown>): void {
	try {
		const dir = traceDir();
		mkdirSync(dir, { recursive: true });
		appendFileSync(join(dir, `${sessionId}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), session: sessionId, ...record })}\n`);
	} catch {
		// A trace that cannot be written must never stop the task.
	}
}

/** "openrouter/openai/gpt-oss-120b" -> provider "openrouter", id "openai/gpt-oss-120b". */
export function splitModel(model: string): { provider: string; id: string } {
	const i = model.indexOf("/");
	return { provider: model.slice(0, i), id: model.slice(i + 1) };
}

const modelName = (m: PiModel | undefined) => (m ? `${m.provider}/${m.id}` : null);

/** The receipt `/route` prints: which model, why (rule ids), and what was weighed. */
export function receipt(d: Decision): string {
	const lines = [
		`copperline/auto → ${d.choice.model} (${d.choice.effort}), tier ${d.tier}${d.fromTier !== null && d.fromTier !== d.tier ? ` (was ${d.fromTier})` : ""}`,
		`rules: ${d.rulesFired.join(", ") || "none"}`,
		`engine ${d.engine}: ${d.advice ? `tier ${d.advice.tier}, confidence ${d.advice.confidence} (${d.advice.reason})` : "no usable advice"}`,
		`floor: tier ${d.floorTier}; spent this task: $${d.costSoFarUsd.toFixed(4)} at list prices; policy ${d.policyVersion}`,
	];
	if (d.considered) {
		const e = d.considered.estimate;
		lines.push(`weighed tier ${d.considered.tier}: ${JSON.stringify(e)}`);
	}
	return lines.join("\n");
}

function signalSummary(f: SessionFeatures): Record<string, number> {
	const out: Record<string, number> = {};
	for (const n of SIGNAL_NAMES) out[n] = signalValue(f.evidence[n]);
	return out;
}

export default function copperline(pi: PiLike): void {
	const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
	const policyPath = process.env.COPPERLINE_POLICY || here("../../policy/copperline.policy.yaml");
	const pricesPath = process.env.COPPERLINE_PRICES || here("../../policy/prices.yaml");
	// A broken policy file must stop Pi at start-up, not mid-task: loadPolicy throws a readable error.
	const { policy, prices } = loadPolicy(policyPath, pricesPath);
	// Two engines behind one interface (types.ts Engine). The policy names one; COPPERLINE_ENGINE or
	// `/route engine <name>` swaps it without touching the policy's rules.
	const engines: Record<string, Engine> = {
		rules: createRulesEngine(policy.tiers.length),
		jev: createJevEngine({ model: policy.engine.model ?? "openrouter/typesafe/jev-1.14", topTier: policy.tiers.length }),
	};
	const wanted = process.env.COPPERLINE_ENGINE || policy.engine.name;
	let engine: Engine = engines[wanted] ?? engines.rules;
	const engineNote = engines[wanted] ? null : `unknown engine "${wanted}": using "rules"`;
	let engineUsdSoFar = 0;
	let delegateUsdSoFar = 0;
	const delegatesBySession = new Map<string, number>();
	let enabled = process.env.COPPERLINE_OFF !== "1";
	let last: Decision | null = null;
	/** The latest decisions, newest last, for /route. */
	const recent: { d: Decision; callIndex: number }[] = [];
	/** Every call of the session so far as the provider reported it (from the latest request). */
	let callsSoFar: CallUsage[] = [];
	const loadedLogged = new Set<string>();
	/** Routed calls per session, counting up (callIndex counts the answers in the context, which drops after a compaction). */
	const callNumbers = new Map<string, number>();

	const lookup = (ctx: RouteContext, choice: ModelChoice): PiModel => {
		const { provider, id } = splitModel(choice.model);
		const m = ctx.modelRegistry.find(provider, id);
		if (!m) throw new Error(`copperline: model ${choice.model} is not in Pi's catalog (check the policy's tiers)`);
		return m;
	};
	const sessionOf = (ctx: RouteContext) => ctx.sessionManager?.getSessionId?.() || "no-session";
	const logLoaded = (session: string) => {
		if (loadedLogged.has(session)) return;
		loadedLogged.add(session);
		writeTrace(session, {
			type: "plugin_loaded",
			plugin: "copperline-router",
			pluginVersion: PLUGIN_VERSION,
			policyVersion: policy.version,
			policyPath,
			engine: policy.engine.name,
			engineNote,
			enabled,
			tiers: policy.tiers,
		});
	};

	pi.registerVirtualModel({
		provider: PROVIDER,
		id: MODEL_ID,
		name: "Copperline router",
		thinkingLevels: ["medium"],
		async route(request, ctx) {
			const session = sessionOf(ctx);
			logLoaded(session);
			const base = { type: "decision", reason: request.reason, pluginVersion: PLUGIN_VERSION, policyVersion: policy.version };

			// Requests the policy does not decide.
			const keep = (m: PiModel | undefined, level: string | undefined, why: string) => {
				const model = m ?? lookup(ctx, policy.tiers[0]);
				const thinkingLevel = level ?? policy.tiers[0].effort;
				writeTrace(session, { ...base, model: modelName(model), effort: thinkingLevel, rulesFired: [why], previous: modelName(request.previous?.model) });
				return { model, thinkingLevel };
			};
			if (request.reason === "direct") return keep(request.previous?.model, request.previous?.thinkingLevel, "DIRECT-KEEP-MODEL");
			if (request.reason === "retry" && request.failed) {
				return { ...keep(request.failed.model, request.failed.thinkingLevel, "RETRY-SAME-MODEL"), state: request.state };
			}
			if (!enabled) {
				const m = request.previous?.model ?? lookup(ctx, policy.tiers[policy.startTier - 1]);
				const lvl = request.previous?.thinkingLevel ?? policy.tiers[policy.startTier - 1].effort;
				return { ...keep(m, lvl, "ROUTER-OFF"), state: request.state };
			}

			// The policy decides.
			const features = buildFeatures(request.messages, { windowCalls: policy.signalWindowCalls, workspaceRoot: ctx.cwd ?? null, nowMs: Date.now() });
			let advice: EngineAdvice | null = null;
			try {
				const reg = ctx.modelRegistry;
				const classify: EngineContext["classify"] = reg.classify
					? async (m, context, options) => {
							const entry = reg.findOfType?.("classifier", m.provider, m.id);
							if (!entry) throw new Error(`${m.provider}/${m.id} is not a classifier model in Pi's catalog`);
							return reg.classify!(entry, context, options);
						}
					: undefined;
				advice = await engine.advise(features, { classify, signal: request.signal });
			} catch {
				advice = null; // the policy records ENGINE-ADVICE-INVALID and carries on
			}
			if (advice?.usage) {
				const u = advice.usage;
				engineUsdSoFar += u.costUsd;
				writeTrace(session, { type: "engine_usage", engine: engine.name, callIndex: features.callIndex, ...u });
				try {
					pi.appendUsage?.({
						kind: "router",
						provider: u.provider,
						model: u.model,
						note: `copperline engine ${engine.name}`,
						usage: {
							input: u.input,
							output: u.output,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: u.input + u.output,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: u.costUsd },
						},
					});
				} catch {
					// usage that cannot be recorded in Pi is still in the trace
				}
			}
			const d = decide({ policy, prices, state: request.state, features, advice, otherSpendUsd: delegateUsdSoFar + engineUsdSoFar });
			last = d;
			recent.push({ d, callIndex: features.callIndex });
			if (recent.length > 5) recent.shift();
			callsSoFar = features.calls;
			const prevCall = features.calls.length ? features.calls[features.calls.length - 1] : null;
			const model = lookup(ctx, d.choice);
			writeTrace(session, {
				...base,
				callNumber: (() => {
					const n = (callNumbers.get(session) ?? 0) + 1;
					callNumbers.set(session, n);
					return n;
				})(),
				callIndex: features.callIndex,
				model: modelName(model),
				effort: d.choice.effort,
				tier: d.tier,
				fromTier: d.fromTier,
				switched: d.switched,
				previous: modelName(request.previous?.model),
				rulesFired: d.rulesFired,
				engine: engine.name,
				engineDetail: advice?.detail ?? null,
				engineNote,
				advice: d.advice,
				considered: d.considered,
				// Staying priced against every other tier, on every call (empty on the first call).
				estimates: d.estimates,
				// On a switch: the warm cache the old model had, and the other models' thinking Pi will not send.
				switchLoses: d.switched ? switchLosses(features, d.choice.model, d.considered?.estimate ?? null) : null,
				costSoFarUsd: d.costSoFarUsd,
				otherSpendUsd: d.otherSpendUsd,
				floorTier: d.floorTier,
				signals: signalSummary(features),
				cache: {
					prefixTokens: features.prefixTokens,
					newTokens: features.newTokens,
					secondsSinceLastCall: features.secondsSinceLastCall,
					compacted: features.compactedSinceLastCall,
					compactedBeforeLastCall: features.compactedBeforeLastCall ?? false,
					// What the request held: messages, and summaries of a compaction among them (with their
					// position and the last answer's), so a compaction the router misses shows in the trace.
					messages: Array.isArray(request.messages) ? request.messages.length : null,
					summaries: Array.isArray(request.messages)
						? request.messages.flatMap((m, i) => (isCompactionSummary(m) ? [{ at: i, ts: (m as { timestamp?: unknown }).timestamp ?? null }] : []))
						: null,
					roles: Array.isArray(request.messages) ? request.messages.slice(0, 3).map((m) => String((m as { role?: unknown })?.role)) : null,
				},
				touchedPaths: features.touchedPaths.length,
				// What the provider reported for the previous call, to check that call's estimate against.
				previousCallUsage: prevCall
					? {
							...prevCall,
							listCostUsd: listCostUsd(prevCall, prices),
							// The policy's latency target: measured and reported, it changes no decision (POLICY.md).
							overLatencyTarget: typeof prevCall.durationMs === "number" ? prevCall.durationMs / 1000 > policy.latencyTargetSeconds : null,
						}
					: null,
			});
			return { model, thinkingLevel: d.choice.effort, state: d.nextState };
		},
	});

	pi.registerCommand("route", {
		description: "Show the router's last decision; `/route off` or `/route on` to switch routing off or on",
		handler(args, ctx) {
			const a = args.trim().toLowerCase();
			const m = /^engine\s+(\S+)$/.exec(a);
			if (m) {
				if (!engines[m[1]]) {
					ctx.ui.notify(`Unknown engine "${m[1]}". Engines: ${Object.keys(engines).join(", ")}`, "warning");
					return;
				}
				engine = engines[m[1]];
				ctx.ui.notify(`Copperline engine is now "${engine.name}" (the policy's rules are unchanged)`, "info");
				return;
			}
			if (a === "off" || a === "on") {
				enabled = a === "on";
				ctx.ui.notify(`Copperline routing is ${enabled ? "on" : "off (every call stays on the model in use)"}`, "info");
				return;
			}
			if (!enabled) ctx.ui.notify("Copperline routing is off. `/route on` turns it back on.", "info");
			if (!recent.length) {
				ctx.ui.notify("No routing decision yet in this session.", "info");
				return;
			}
			const latest = recent.slice(-3).map((r) => explainDecision(r.d, r.callIndex, policy));
			ctx.ui.notify([`Latest routing decisions (policy ${policy.version}):`, ...latest, "", receiptText(taskReceipt(callsSoFar, prices, policy))].join("\n"), "info");
		},
	});

	// Level 2: the delegate tool (only if the policy has a delegate section; COPPERLINE_DELEGATE=0 hides it).
	const dp = policy.delegate;
	if (dp && process.env.COPPERLINE_DELEGATE !== "0" && pi.registerTool) {
		pi.registerTool({
			name: "delegate",
			label: "Delegate",
			description: [
				"Hand a self-contained sub-task to a fresh helper agent, which runs on a cheaper model when the routing policy allows.",
				"Use it to search across many files (where something is defined, called or configured), to review a change, or for a small edit you can specify exactly.",
				"It costs much less than doing a wide search yourself: the helper starts with an empty context and does not resend this conversation.",
				"The helper sees nothing of this conversation: write a complete spec (what to find or do, where to look, what to report). It replies with a short report.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					kind: { type: "string", enum: [...DELEGATE_KINDS], description: "search (read-only search), review (read-only review), edit (may change files)" },
					spec: { type: "string", description: "The complete, self-contained task for the helper" },
					files: { type: "array", items: { type: "string" }, description: "Files or folders the helper should start from (optional)" },
				},
				required: ["kind", "spec"],
				additionalProperties: false,
			},
			async execute(_id, params, signal, _onUpdate, ctx) {
				const p = (params ?? {}) as { kind?: string; spec?: string; files?: unknown };
				const kind = (DELEGATE_KINDS as readonly string[]).includes(String(p.kind)) ? (p.kind as DelegateKind) : null;
				const spec = typeof p.spec === "string" ? p.spec.trim() : "";
				const files = Array.isArray(p.files) ? p.files.filter((f): f is string => typeof f === "string").slice(0, 50) : [];
				const session = sessionOf(ctx);
				const fail = (text: string) => ({ content: [{ type: "text" as const, text }], details: { error: text }, isError: true });
				if (!kind || !spec) return fail("delegate needs kind (search, review or edit) and a non-empty spec.");
				const used = delegatesBySession.get(session) ?? 0;
				if (used >= dp.maxPerTask) return fail(`No more sub-tasks: the policy allows ${dp.maxPerTask} per task. Do this step yourself.`);
				const route = routeDelegate(policy, kind, spec, files);
				const choice = enabled ? route.choice : (last?.choice ?? policy.tiers[policy.startTier - 1]);
				const rule = enabled ? route.rule : "ROUTER-OFF";
				delegatesBySession.set(session, used + 1);
				writeTrace(session, { type: "delegate_route", kind, tier: enabled ? route.tier : null, model: choice.model, effort: choice.effort, rule, floorIds: route.floorIds, specChars: spec.length, spec: spec.length > 8000 ? `${spec.slice(0, 8000)}…` : spec, files });
				const r = await runChild(childArgs(kind, choice, spec, files), { cwd: ctx.cwd ?? process.cwd(), timeoutSeconds: dp.timeoutSeconds, signal });
				const cost = r.calls.reduce((s, c) => s + c.costUsd, 0);
				delegateUsdSoFar += cost;
				for (const u of r.rawUsage) {
					try {
						pi.appendUsage?.({ kind: "subagent", provider: u.provider, model: u.model, usage: u.usage, note: `copperline delegate ${kind}` });
					} catch {
						// still in the trace
					}
				}
				writeTrace(session, { type: "delegate_end", kind, model: choice.model, ok: r.ok, error: r.error, seconds: r.seconds, calls: r.calls.length, costUsd: cost, usage: r.calls });
				const head = `[sub-agent: ${kind} on ${choice.model.split("/").pop()} (${rule}), ${r.calls.length} calls, ${r.seconds.toFixed(0)} s]`;
				if (!r.ok) return fail(`${head}\nThe sub-agent did not finish: ${r.error ?? "unknown error"}. ${r.report ? `Partial report:\n${r.report}` : ""}`);
				const report = r.report.length > 12_000 ? `${r.report.slice(0, 12_000)}\n[report cut at 12,000 characters]` : r.report;
				return { content: [{ type: "text", text: `${head}\n${report}` }], details: { kind, model: choice.model, calls: r.calls.length, costUsd: cost } };
			},
		});
	}

	// The receipt at the end of each task: written to the trace and shown to the engineer.
	pi.on?.("agent_settled", (_event, ctx) => {
		try {
			const entries = ctx.sessionManager?.getEntries?.() ?? [];
			const messages = entries
				.filter((e): e is { type: string; message: unknown } => typeof e === "object" && e !== null && (e as { type?: unknown }).type === "message")
				.map((e) => e.message);
			const calls = buildFeatures(messages, { windowCalls: policy.signalWindowCalls, workspaceRoot: ctx.cwd ?? null, nowMs: Date.now() }).calls;
			if (!calls.length) return;
			const r = taskReceipt(calls, prices, policy);
			writeTrace(sessionOf(ctx), {
				type: "receipt",
				pluginVersion: PLUGIN_VERSION,
				policyVersion: policy.version,
				enabled,
				engine: engine.name,
				engineUsd: engineUsdSoFar,
				delegates: delegatesBySession.get(sessionOf(ctx)) ?? 0,
				delegateUsd: delegateUsdSoFar,
				...r,
			});
			ctx.ui?.notify(receiptText(r), "info");
		} catch {
			// A receipt that cannot be built must never stop Pi.
		}
	});
}

export type { Policy };
