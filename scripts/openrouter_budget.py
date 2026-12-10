#!/usr/bin/env python3
"""Prints what can still be spent on OpenRouter, in US dollars: the lower of the account's remaining credit
and the key's remaining limit (if the key has one). Free API calls; the key is never printed.

Usage: scripts/openrouter_budget.py            -> e.g. "7.37"
       scripts/openrouter_budget.py --detail   -> the two figures and the key's limit
"""
import json, os, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def key() -> str:
    k = os.environ.get("OPENROUTER_API_KEY", "").replace("\r", "").strip()
    if not k and (ROOT / ".env").exists():
        for line in (ROOT / ".env").read_text().splitlines():
            line = line.replace("\r", "").strip()
            if line.startswith("OPENROUTER_API_KEY="):
                k = line.split("=", 1)[1].strip().strip("'\"")
    if not k:
        sys.exit("no OPENROUTER_API_KEY")
    return k


def get(url: str, k: str) -> dict:
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + k})
    return json.load(urllib.request.urlopen(req, timeout=30))["data"]


def main() -> None:
    k = key()
    try:
        c = get("https://openrouter.ai/api/v1/credits", k)
        info = get("https://openrouter.ai/api/v1/key", k)
    except Exception as e:  # never print the request: it holds the key
        sys.exit(f"could not read the OpenRouter balance ({type(e).__name__})")
    credit_left = c["total_credits"] - c["total_usage"]
    key_left = info.get("limit_remaining")
    left = credit_left if key_left is None else min(credit_left, key_left)
    if "--detail" in sys.argv:
        print(f"credit left {credit_left:.2f}; key limit {info.get('limit')} ({info.get('limit_reset')}), "
              f"left on the key {key_left if key_left is None else f'{key_left:.2f}'}; can spend {left:.2f}")
    else:
        print(f"{left:.2f}")


if __name__ == "__main__":
    main()
