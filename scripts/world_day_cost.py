#!/usr/bin/env python3
"""Expected load and spend of the draft world (interim/world/world.yaml), worked out offline.

Usage: ~/.local/share/uv/tools/harbor/bin/python scripts/world_day_cost.py [world.yaml]
(needs PyYAML; the container's system python3 lacks it, Harbor's own Python has it)
Repeats the arithmetic of the published Sim Hours components (software/task-runner,
model-router, llm-provider, usage-meter 1.0.0, read with component_get on 8 Dec) for a steady
minute with no fault, then for a day, and for the case where the meter stops counting cached
tokens (S3, usage_fields_renamed: only the meter's figure rises). It also prints, for comparison,
the real bill if caching really stopped; none of our three scenarios uses that case.
Floor work is taken at its expected share; the simulator draws it at random, so a real day varies.
It does not run Sim Hours and checks nothing there.
"""
import sys
from pathlib import Path

import yaml

path = Path(sys.argv[1] if len(sys.argv) > 1 else "interim/world/world.yaml")
w = yaml.safe_load(path.read_text())
c = {x["id"]: x for x in w["components"]}
uses = {x["use"].split("@")[0]: x["props"] for x in w["components"]}
run, rt, pv, mt = (uses[k] for k in ("software/task-runner", "software/model-router",
                                     "software/llm-provider", "software/usage-meter"))

per_min = min(run["processes"] * run["tasks_per_min"], 40)          # task-runner derive.per_minute
inp, out = run["input_tokens"], run["output_tokens"]
cached = inp * run["cached_share_bp"] // 10000                       # derive.cached_tokens (integer)
floor_share = run["floor_share_bp"] / 10000
price = {3: pv["premium_price"], 2: pv["standard_price"], 1: pv["economy_price"]}
default_tier, floor_tier = rt["default_tier"], rt["floor_tier"]


def call_micro(p, cached_tok, cached_bp, mult):
    """billed_micro / record_micro of one call: millionths of a minor unit."""
    return (inp - cached_tok) * p + cached_tok * p * cached_bp // 10000 + out * p * mult


def day_minor(cached_tok, cached_bp, mult, floor_work_tier=None):
    # model-router: tier = max(default_tier, floor if the path is review/plan, 1)
    ft = floor_tier if floor_work_tier is None else floor_work_tier
    per_call = (1 - floor_share) * call_micro(price[default_tier], cached_tok, cached_bp, mult) \
        + floor_share * call_micro(price[ft], cached_tok, cached_bp, mult)
    return per_call * per_min * 1440 / 1_000_000


print(f"world: {path}")
# model-router 1.0.0: on_init stores the floor under props.policy_field, but the plugin reads
# state.plugin_field, whose init is the fixed string "floor". Any other name: floor 0 from the start.
if rt["policy_field"] != "floor":
    print(f"PROBLEM: router policy_field is {rt['policy_field']!r}; the plugin reads 'floor', so the floor is 0 with no fault")
print(f"load: {per_min} calls/min; router plan_rpm {rt['plan_rpm']}; provider {pv['rpm_per_key']} rpm per key")
print(f"tokens/min on the key: {per_min * (inp + out)} (provider tpm {pv['tpm_per_key']})")
ok_rpm = per_min <= min(rt["plan_rpm"], pv["rpm_per_key"])
ok_tpm = per_min * (inp + out) <= pv["tpm_per_key"]
print(f"no-fault run inside the limits: requests {'yes' if ok_rpm else 'NO'}, tokens {'yes' if ok_tpm else 'NO'}")
normal = day_minor(cached, pv["cached_price_bp"], pv["output_price_multiple"])
no_cache = day_minor(0, pv["cached_price_bp"], pv["output_price_multiple"])
meter_v2 = day_minor(0, mt["cached_price_bp"], mt["output_price_multiple"])  # meter reads 0 cached
print(f"cached tokens per call: {cached} of {inp}")
print(f"spend per day, minor units (cents): normal {normal:.0f}; "
      f"if caching really stopped (real bill, no scenario) {no_cache:.0f}; meter misreads cached as 0 (S3, meter only) {meter_v2:.0f}")
b = mt["daily_budget_minor"]
print(f"meter daily_budget_minor {b}: normal day {'under' if normal < b else 'OVER'}; "
      f"S3 (meter reads cached as 0) {'OVER (alert fires)' if meter_v2 > b else 'under (no alert)'}")
print(f"minutes until the budget is passed: normal {b / normal * 1440:.0f}; S3 {b / meter_v2 * 1440:.0f}")
# policy_field_renamed: floor read as 0, so review/plan run on max(default_tier, 0, 1)
floor_lost = day_minor(cached, pv["cached_price_bp"], pv["output_price_multiple"], max(default_tier, 1))
print(f"floor lost (review/plan on tier {max(default_tier, 1)} instead of {floor_tier}): "
      f"spend per day {floor_lost:.0f}, {100 * (normal - floor_lost) / normal:.1f}% below normal; "
      f"per 5 min {normal / 288:.1f} -> {floor_lost / 288:.1f}")
print(f"floor-path tasks per 5 min (expected): {per_min * 5 * floor_share:.0f} of {per_min * 5}")


def minute_on_key(n):
    """One minute of n requests on the one key, in order, as llm-provider 1.0.0 counts them:
    every request adds 1 request and its tokens to the minute's counts (a rejected one too),
    then it is a 429 if either count is over the limit. Returns (ok, rate_limited)."""
    reqs = toks = ok = 0
    for _ in range(n):
        reqs += 1
        toks += inp + out
        if reqs > pv["rpm_per_key"] or toks > pv["tpm_per_key"]:
            continue
        ok += 1
    return ok, n - ok


# S2 (interim/SCENARIOS.md): task-runner traffic_spike, factor SPIKE_FACTOR.
# The fault sets tasks_per_min = min(tasks_per_min * factor, 30) for each process.
# The router lets everything through (plan_rpm at its maximum) and, with max_fallbacks 0,
# does not retry; the runners do not retry either (retry_copies 0).
SPIKE_FACTOR = 2
spiked = min(min(run["tasks_per_min"] * SPIKE_FACTOR, 30) * run["processes"], 40)
assert spiked <= rt["plan_rpm"], "router budget would reject first; S2's numbers below assume it does not"
ok0, lim0 = minute_on_key(per_min)
ok1, lim1 = minute_on_key(spiked)
print(f"S2 traffic_spike x{SPIKE_FACTOR}: {per_min} -> {spiked} calls/min on the key; "
      f"tokens/min {spiked * (inp + out)} (limit {pv['tpm_per_key']}), so the "
      f"{'requests' if spiked > pv['rpm_per_key'] else 'tokens'} limit is the one crossed")
print(f"S2 per 5 min: sent {per_min * 5} -> {spiked * 5}; ok {ok0 * 5} -> {ok1 * 5}; "
      f"rate-limited (429) {lim0 * 5} -> {lim1 * 5}")
