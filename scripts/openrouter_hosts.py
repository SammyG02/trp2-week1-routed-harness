#!/usr/bin/env python3
"""Which host OpenRouter used for each call, and what it charged, next to the list price.

Usage: scripts/openrouter_hosts.py <out.jsonl> <runs-dir> [<runs-dir> ...]

For every assistant message in the Pi session files under the given folders that came through
OpenRouter (provider "openrouter", with a responseId), asks OpenRouter's generation endpoint
(GET /api/v1/generation?id=...) which host served it and what it cost, and writes one JSON line per
call: session file, model, responseId, host, OpenRouter's total cost, Pi's token counts, and the cost
at the list prices in policy/prices.yaml. Calls already in <out.jsonl> are not asked again.

The key is read from $OPENROUTER_API_KEY or the repository's .env. It is never printed or written.
"""
import json, os, sys, time, urllib.error, urllib.request
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def api_key() -> str:
    k = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not k and (ROOT / ".env").exists():
        for line in (ROOT / ".env").read_text().splitlines():
            line = line.strip().replace("\r", "")
            if line.startswith("OPENROUTER_API_KEY="):
                k = line.split("=", 1)[1].strip().strip("'\"")
    if not k:
        sys.exit("no OPENROUTER_API_KEY")
    return k


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out = Path(sys.argv[1])
    prices = yaml.safe_load((ROOT / "policy/prices.yaml").read_text())["models"]
    done = set()
    if out.exists():
        done = {json.loads(l)["responseId"] for l in out.read_text().splitlines() if l.strip()}
    key = api_key()
    todo = []
    for d in sys.argv[2:]:
        for f in sorted(Path(d).rglob("agent/pi/sessions/*.jsonl")):
            for line in f.read_text().splitlines():
                m = (json.loads(line).get("message") or {})
                if m.get("role") != "assistant" or m.get("provider") != "openrouter" or not m.get("responseId"):
                    continue
                if m["responseId"] in done:
                    continue
                todo.append((f, m))
    print(f"{len(todo)} calls to look up", file=sys.stderr)
    with out.open("a") as w:
        for i, (f, m) in enumerate(todo):
            u = m.get("usage") or {}
            model = f"openrouter/{m['model']}"
            p = prices.get(model)
            lst = None
            if p:
                lst = (u.get("input", 0) * p["input"] + u.get("cacheRead", 0) * p["cache_read"]
                       + u.get("cacheWrite", 0) * p["input"] * p.get("cache_write_multiplier", 1)
                       + u.get("output", 0) * p["output"]) / 1e6
            rec = {"session": str(f.relative_to(ROOT)) if f.is_absolute() else str(f), "model": model,
                   "responseId": m["responseId"], "input": u.get("input"), "cacheRead": u.get("cacheRead"),
                   "output": u.get("output"), "reasoning": u.get("reasoning"),
                   "piCostUsd": (u.get("cost") or {}).get("total"), "listCostUsd": lst}
            req = urllib.request.Request(f"https://openrouter.ai/api/v1/generation?id={m['responseId']}",
                                         headers={"Authorization": "Bearer " + key})
            try:
                d = json.load(urllib.request.urlopen(req, timeout=30))["data"]
                rec.update(host=d.get("provider_name"), openrouterCostUsd=d.get("total_cost"),
                           nativeCached=d.get("native_tokens_cached"), nativePrompt=d.get("native_tokens_prompt"),
                           nativeCompletion=d.get("native_tokens_completion"))
            except urllib.error.HTTPError as e:
                rec.update(host=None, error=f"HTTP {e.code}")
            except Exception as e:  # never print the request (it holds the key)
                rec.update(host=None, error=type(e).__name__)
            w.write(json.dumps(rec) + "\n")
            if i % 50 == 49:
                print(f"{i + 1}/{len(todo)}", file=sys.stderr)
            time.sleep(0.15)


if __name__ == "__main__":
    main()
