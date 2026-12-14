"""Verify score deltas and both token denominators from paired receipts."""
import csv
import json
from pathlib import Path

root = Path(__file__).resolve().parent
pairs = list(csv.DictReader((root/"paired.tsv").open(encoding="utf8"), delimiter="\t"))
prep = json.loads((root/"prompts.json").read_text(encoding="utf8"))["tokens"]
n = len(pairs)
assert n == len({r["question_sha256"] for r in pairs}) == 1319
totals = []
for arm in ["base","agent"]:
    assert all(r[arm] in ("0","1") for r in pairs)
    hits = sum(int(r[arm]) for r in pairs)
    tokens = sum(int(r[arm+"_in"])+int(r[arm+"_out"]) for r in pairs)
    totals.append((hits,tokens))
    print(f"{arm}: {hits}/{n} ({hits/n:.2%}), {tokens} downstream tokens")
assert totals == [(1242,401476),(1254,398283)]
wins = sum(r["base"] < r["agent"] for r in pairs)
losses = sum(r["base"] > r["agent"] for r in pairs)
assert (wins, losses, prep) == (17, 5, 5037)
base, agent = [t for _,t in totals]
print(f"{wins} wins, {losses} losses, {(wins-losses)*100/n:+.2f} percentage points")
print(f"Token change: {agent/base-1:+.2%} downstream, {(agent+prep)/base-1:+.2%} with preparation")
