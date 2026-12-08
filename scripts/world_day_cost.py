#!/usr/bin/env python3
"""Expected load and spend of the draft world (interim/world/world.yaml), worked out offline.

Usage: ~/.local/share/uv/tools/harbor/bin/python scripts/world_day_cost.py [world.yaml]
(needs PyYAML; the container's system python3 lacks it, Harbor's own Python has it)
Repeats the arithmetic of the published Sim Hours components (software/task-runner,
model-router, llm-provider, usage-meter 1.0.0, read with component_get on 8 Dec) for a steady
minute with no fault, then for a day, and for the cases where cached tokens stop counting
(prompt_prefix_changed: the real bill rises; usage_fields_renamed: only the meter's figure rises).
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
      f"cache stops matching (real bill) {no_cache:.0f}; meter misreads cached as 0 (meter only) {meter_v2:.0f}")
b = mt["daily_budget_minor"]
print(f"meter daily_budget_minor {b}: normal day {'under' if normal < b else 'OVER'}; "
      f"no-cache day {'OVER (alert fires)' if no_cache > b else 'under (no alert)'}")
print(f"minutes until the budget is passed: normal {b / normal * 1440:.0f}; no-cache {b / no_cache * 1440:.0f}")
# policy_field_renamed: floor read as 0, so review/plan run on max(default_tier, 0, 1)
floor_lost = day_minor(cached, pv["cached_price_bp"], pv["output_price_multiple"], max(default_tier, 1))
print(f"floor lost (review/plan on tier {max(default_tier, 1)} instead of {floor_tier}): "
      f"spend per day {floor_lost:.0f}, {100 * (normal - floor_lost) / normal:.1f}% below normal; "
      f"per 5 min {normal / 288:.1f} -> {floor_lost / 288:.1f}")
print(f"floor-path tasks per 5 min (expected): {per_min * 5 * floor_share:.0f} of {per_min * 5}")
