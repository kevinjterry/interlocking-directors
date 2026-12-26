#!/usr/bin/env python3
"""Sanity checks for data/directors.json against the vote filings (no network access)."""
import json
import sys
from collections import Counter

import build as b

d = json.loads((b.ROOT / "data" / "directors.json").read_text())
people = {p["id"]: p["name"] for p in d["people"]}
ids = {c["id"] for c in d["companies"]}
pairs = Counter((s["person"], s["company"]) for s in d["seats"])
bad = [f"duplicate seat {k}" for k, v in pairs.items() if v > 1]
bad += [f"broken reference {s}" for s in d["seats"] if s["person"] not in people or s["company"] not in ids]
bad += [f"bad link {l}" for l in d["companyLinks"] for p in l["people"]
        if (p, l["source"]) not in pairs or (p, l["target"]) not in pairs]
bad += [f"unusual board size: {c['name']} {c['boardSize']}" for c in d["companies"] if c["coverage"] == "full" and not 3 <= c["boardSize"] <= 20]

dropped = json.loads((b.RAW / "dropped.json").read_text())
info = b.analyse()[-1]
total = unmatched = parsed = 0
for c in d["companies"]:
    vote = info.get(c["cik"], {}).get("vote")
    names = b.nominees(b.FIL / vote["file"]) if vote and c["ticker"] != "ACGL" else []
    parsed += len(names) >= 3
    have = [people[s["person"]] for s in d["seats"] if s["company"] == c["id"]]
    have += [x["name"] for x in dropped if x["cik"] == c["name"]]
    for n in names:
        total += 1
        w = b.word_set(n)
        if not any(b.tokens(h)[-1] in w or b.surname(h) in w for h in have):
            unmatched += 1
            print("nominee not in dataset:", c["name"], "|", n)
print(f"{total} nominees read from {parsed} vote tables, {unmatched} unmatched")
print("\n".join(bad) or "structure ok")
sys.exit(bool(bad))
