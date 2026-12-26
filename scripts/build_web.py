#!/usr/bin/env python3
"""Write public/data/boards.json, the compact copy of data/directors.json that the website loads."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    d = json.loads((ROOT / "data/directors.json").read_text())
    ci = {c["id"]: i for i, c in enumerate(d["companies"])}
    pi = {p["id"]: i for i, p in enumerate(d["people"])}
    rows = lambda items: "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in items) + "\n]"
    # Our two company lists word industries differently, so data/industries.json sorts them into standard ones
    groups = json.loads((ROOT / "data/industries.json").read_text())
    standard = {label: name for name, labels in groups["industries"].items() for label in labels}
    standard |= {company: name for name, members in groups["exceptions"].items() for company in members}
    companies = [[c["name"], c["ticker"] or "", c["sector"], c["industry"], c["hq"],
                  1 if c["sp500"] else 0, c["fortuneRank"] or 0, c["coverage"], c["cik"] or 0,
                  c["valueRank"] or 0, c["defenseRank"] or 0,
                  standard.get(c["ticker"] or c["name"]) or standard[c["industry"]]] for c in d["companies"]]
    people = [[p["id"], p["name"]] for p in d["people"]]
    # flags: 1 = executive, 2 = leaving, 4 = seen in recent filings only, not in the latest vote, 8 = from an unconfirmed or old list
    seats = [[pi[s["person"]], ci[s["company"]],
              (1 if s["executive"] else 0) | (2 if s.get("leaving") else 0) | (4 if s["basis"] == "recent filing" else 0) | (8 if s["basis"] == "unconfirmed list" else 0),
              s.get("title") or ""] for s in d["seats"]]
    # General sources come from data/sources.json; boards read outside the SEC data bring their own
    sources = json.loads((ROOT / "data/sources.json").read_text())
    names = {c["name"]: i for i, c in enumerate(d["companies"])}
    boards = [[names[b["company"]], b["source"] if b["source"].startswith("http") else "", b["asOf"]]
              for b in json.loads((ROOT / "data/private_boards.json").read_text()) if b["directors"]]
    out = ROOT / "public/data/boards.json"
    out.write_text("{\n"
                   f'"asOf": {json.dumps(d["meta"]["asOf"])},\n"notCovered": {json.dumps(d["meta"]["fortune500NotCovered"])},\n'
                   f'"sources": {rows(sources)},\n"boardSources": {rows(boards)},\n"companies": {rows(companies)},\n"people": {rows(people)},\n"seats": {rows(seats)}\n}}\n')
    print(f"{out.relative_to(ROOT)}: {out.stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
