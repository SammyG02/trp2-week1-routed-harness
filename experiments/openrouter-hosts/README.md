# Which host OpenRouter used, and what it charged (tuning runs)

Built by `scripts/openrouter_hosts.py tuning-calls.jsonl runs/tuning` on 10 Dec 2026: for each OpenRouter call in the
tuning sessions, OpenRouter's generation record (host, total cost) next to the same tokens at list price
(policy/prices.yaml). One line per call in [tuning-calls.jsonl](tuning-calls.jsonl).

| Model | Host | Calls | Charged | At list price | Charged ÷ list |
|---|---|---|---|---|---|
| deepseek/deepseek-v4.1-flash | Fireworks | 25 | $0.0093 | $0.0075 | 1.25 |
| deepseek/deepseek-v4.1-flash | Ionstream | 47 | $0.0339 | $0.0162 | 2.10 |
| deepseek/deepseek-v4.1-flash | Relace | 201 | $0.0816 | $0.0917 | 0.89 |
| deepseek/deepseek-v4.1-flash | Wafer | 40 | $0.0264 | $0.0139 | 1.90 |
| google/gemini-3.5-flash-lite | Google | 6 | $0.0102 | $0.0102 | 1.00 |
| google/gemini-4-hydrogen | Google | 136 | $1.2222 | $1.2222 | 1.00 |
| openai/gpt-oss-120b | Crusoe | 1 | $0.0001 | $0.0002 | 0.58 |
| openai/gpt-oss-120b | Parasail | 3 | $0.0065 | $0.0060 | 1.08 |

OpenRouter keeps a session on one host: of 293 consecutive DeepSeek calls, 292 stayed on the same host (92% of their prompt tokens read from cache); the one that moved read none.
