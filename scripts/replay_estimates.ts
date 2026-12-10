// Replays recorded Pi sessions through the router's estimator and compares each call's estimated
// cost with what the call really cost at list prices. No model is called.
//
//   node scripts/replay_estimates.ts <session.jsonl> [...]
//
// For each answered call k: the messages before it are what Pi sent; "now" is when the call started
// (its timestamp minus its duration). The model in use is the previous call's; if call k ran on the
// same model the estimate is stayUsd, otherwise switchUsd. Prints the median and range of
// actual / estimate, for staying and for switching.
import { readFileSync } from "node:fs";
import { buildFeatures } from "../plugin/src/features.ts";
import { estimateSwitch, listCostUsd } from "../plugin/src/cost.ts";
import { loadPolicy } from "../plugin/src/policy.ts";

const here = new URL("..", import.meta.url).pathname;
const { policy, prices } = loadPolicy(`${here}policy/copperline.policy.yaml`, `${here}policy/prices.yaml`);
const effortOf = (model: string) => policy.tiers.find((t) => t.model === model)?.effort ?? "medium";

const rows: { kind: string; ratio: number; est: number; actual: number }[] = [];
for (const file of process.argv.slice(2)) {
	const msgs = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "message").map((e) => e.message);
	let prevModel: string | null = null;
	msgs.forEach((m, k) => {
		if (m.role !== "assistant" || !m.usage) return;
		const model = `${m.provider}/${m.model}`;
		const u = m.usage;
		if ((u.input ?? 0) + (u.cacheRead ?? 0) <= 0) return; // failed call
		if (prevModel && Object.hasOwn(prices, model) && Object.hasOwn(prices, prevModel)) {
			const started = m.timestamp - (m.durationMs ?? 0);
			const f = buildFeatures(msgs.slice(0, k), { windowCalls: policy.signalWindowCalls, workspaceRoot: null, nowMs: started });
			const e = estimateSwitch({
				prefixTokens: f.prefixTokens, newTokens: f.newTokens, expectedOutputTokens: f.avgOutputTokens,
				secondsSinceLastCall: f.secondsSinceLastCall, compactedSinceLastCall: f.compactedSinceLastCall,
				current: { model: prevModel, effort: effortOf(prevModel) }, candidate: { model, effort: effortOf(model) }, prices,
				candidateLastCall: f.lastCallByModel?.[model] ?? null,
			});
			const est = model === prevModel ? e.stayUsd : e.switchUsd;
			const actual = listCostUsd({ at: m.timestamp, model, input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, piCostUsd: 0 }, prices);
			if (est > 0) rows.push({ kind: model === prevModel ? "stay" : "switch", ratio: actual / est, est, actual });
		}
		prevModel = model;
	});
}
const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
for (const kind of ["stay", "switch"]) {
	const r = rows.filter((x) => x.kind === kind).map((x) => x.ratio);
	if (!r.length) continue;
	const within = r.filter((x) => x >= 0.8 && x <= 1.25).length / r.length;
	const sum = (k: "est" | "actual") => rows.filter((x) => x.kind === kind).reduce((s, x) => s + x[k], 0);
	console.log(`${kind}: n=${r.length} actual/estimate median ${q(r, 0.5).toFixed(2)} (p10 ${q(r, 0.1).toFixed(2)}, p90 ${q(r, 0.9).toFixed(2)}), ${Math.round(100 * within)}% within -20%/+25%; sum estimated $${sum("est").toFixed(4)} vs actual $${sum("actual").toFixed(4)}`);
}
