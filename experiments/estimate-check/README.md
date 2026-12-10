# Cost estimates against the usage the provider reported (tuning runs, 10 Dec)

Two checks, both reproducible from committed files.

## 1. Replay (`scripts/replay_estimates.ts`)

Replays the 7 Best sessions of tuning set 1 (policy 0.6.0 and 0.7.0) and the 0.8.0 check run through the
estimator, call by call, and compares each estimate with the call's real cost at the same list prices.
No model is called.

Estimator of plugin 0.3.0 (prices a switch back to a recently used model as reading its last prompt from cache):
```
stay: n=235 actual/estimate median 1.05 (p10 0.67, p90 2.46), 44% within -20%/+25%; sum estimated $0.8511 vs actual $0.9323
switch: n=20 actual/estimate median 0.91 (p10 0.63, p90 2.17), 55% within -20%/+25%; sum estimated $0.2194 vs actual $0.2383
```
The estimator before that change (a switch always priced with a cold cache):
```
stay: n=235 actual/estimate median 1.05 (p10 0.67, p90 2.46), 44% within -20%/+25%; sum estimated $0.8511 vs actual $0.9323
switch: n=20 actual/estimate median 0.60 (p10 0.23, p90 1.02), 35% within -20%/+25%; sum estimated $0.3862 vs actual $0.2383
```
**Finding:** after a switch back to a model used earlier in the task, the provider still had that model's last
prompt cached (for example DeepSeek read 44,224 of 49,229 prompt tokens after a 2 -> 1 switch). The old
estimator priced every switch cold and overstated switch costs by 62% in total, which made step-downs look
like they never pay back. Calls that stay on a model are noisy one by one (DeepSeek's output length varies
and some hosts miss the cache now and then) but right in total within 9%.

Sessions: runs/tuning/check-p0.8.0/Best/gidgethub__gidgethub-225/jobs/smoke/gidgethub__gidgethub-225__LxuLLq4/agent/pi/sessions/2026-12-10T15-14-05-081Z_01a26084-ca98-7198-beea-44378607675f.jsonl runs/tuning/set1-p0.7.0/Best/gidgethub__gidgethub-225/jobs/smoke/gidgethub__gidgethub-225__NtYKiHZ/agent/pi/sessions/2026-12-09T20-26-34-403Z_01a25c7c-860f-7630-ba7e-e8a8a5cce0a3.jsonl runs/tuning/set1-p0.7.0/Best/macbre__sql-metadata-553/jobs/smoke/macbre__sql-metadata-553__Vwbv3i3/agent/pi/sessions/2026-12-09T20-11-32-560Z_01a25c6e-c34f-709e-bf6a-6ce9469f4436.jsonl runs/tuning/set1-p0.7.0/Best/pallets__click-3239/jobs/smoke/pallets__click-3239__FiyuFUK/agent/pi/sessions/2026-12-09T20-17-51-388Z_01a25c74-8b1b-754f-8abd-81ff541ee6dc.jsonl runs/tuning/set1/Best/gidgethub__gidgethub-225/jobs/smoke/gidgethub__gidgethub-225__AmfFxNs/agent/pi/sessions/2026-12-09T16-30-49-451Z_01a25ba4-b06a-77fb-9a52-6e812a80b91e.jsonl runs/tuning/set1/Best/macbre__sql-metadata-553/jobs/smoke/macbre__sql-metadata-553__jfgjVwr/agent/pi/sessions/2026-12-09T15-59-50-899Z_01a25b88-5472-77f5-bba9-ef0a568c182b.jsonl runs/tuning/set1/Best/pallets__click-3239/jobs/smoke/pallets__click-3239__3EHXDzH/agent/pi/sessions/2026-12-09T16-25-46-125Z_01a25ba0-0f8d-7537-992e-24849e33a4b7.jsonl 

## 2. Recorded decisions (`scripts/check_estimates.py`)

The estimates the router wrote in its decision records, against the next decision's `previousCallUsage`:
[tuning.md](tuning.md). These are the 0.2.0 plugin's estimates (before the change above), on the 39
decisions that carried one.

## Prices paid are not list prices for DeepSeek

OpenRouter serves DeepSeek V4.1 Flash from several hosts at different prices, and keeps a session on one host
(292 of 293 consecutive calls). Over 313 tuning calls DeepSeek cost 1.17x its list price; Hydrogen exactly
its list price. Per host: [../openrouter-hosts/](../openrouter-hosts/). The estimator uses list prices, so
for DeepSeek "paid / estimate" also carries the host's price.

## Why a switch's first call is often cheaper than estimated (10 Dec)

Pi sends a model only its own thinking blocks, so a switch also makes the prompt smaller: in
`runs/tuning/check-p0.8.0/` the 1 -> 2 switch at call 25 sent Hydrogen 16,626 prompt tokens where DeepSeek's last
request had 19,427; DeepSeek's 18 thinking blocks were 16,703 characters (about 2,800 tokens). Subtracting that
from the estimate was tried and measured on the 23 switches of the replay: the median moved from 0.96 to 0.99 but
the total went from 9% under to 19% under, so it was not kept. The estimator leaves thinking in the prompt.
