#!/usr/bin/env python3
"""Download the filings used to confirm who currently sits on each board.

For every company in data/lists/sp500.csv, data/lists/fortune500.csv and data/more_companies.csv, saves to data/raw/filings/:
  - the latest annual-meeting vote 8-K (Item 5.07)
  - 8-Ks reporting board/officer changes (Item 5.02) filed since that meeting
  - Form 3s filed after the last bulk quarter (new insiders)
and writes data/raw/filings/index.json. Cached files are not downloaded again;
delete data/raw/submissions/ to look for newer filings.
"""
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

from fetch_sec import RAW, contact

UA = contact()
MEETING_SINCE = "2025-10-01"
OUT = RAW / "filings"
SUBS = RAW / "submissions"
_lock, _next = Lock(), [0.0]


def fetch(url, dest):
    """Download url to dest, at most ~6 requests/second (SEC limit is 10)."""
    if dest.exists():
        return True
    for attempt in range(3):
        with _lock:
            wait = max(0, _next[0] - time.time())
            _next[0] = max(time.time(), _next[0]) + 0.17
        time.sleep(wait)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                dest.write_bytes(r.read())
            return True
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                print(f"SEC refused the request (HTTP {e.code}); stopping.", file=sys.stderr)
                os._exit(1)
            err = e
        except OSError as e:
            err = e
        time.sleep(2 * (attempt + 1))
    print(f"failed: {url}: {err}", file=sys.stderr)
    return False


def bulk_cutoff():
    """First day after the newest downloaded bulk quarter."""
    y, q = max(p.name[:6] for p in RAW.glob("*_form345.zip")).split("q")
    y, q = int(y), int(q)
    return f"{y + 1}-01-01" if q == 4 else f"{y}-{q * 3 + 1:02d}-01"


def company(cik, cutoff):
    sub = SUBS / f"{cik}.json"
    if not fetch(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", sub):
        return cik, None
    r = json.loads(sub.read_text())["filings"]["recent"]
    rows = [dict(zip(r, vals)) for vals in zip(*r.values())]
    eightk = [f for f in rows if f["form"] in ("8-K", "8-K/A")]
    votes = [f for f in eightk if "5.07" in f["items"] and f["form"] == "8-K"
             and f["filingDate"] >= MEETING_SINCE]
    since = min((f["filingDate"] for f in votes), default=MEETING_SINCE)  # a later vote may be a special meeting
    want = [("vote", f) for f in votes]
    want += [("change", f) for f in eightk if "5.02" in f["items"] and f["filingDate"] >= since]
    want += [("form3", f) for f in rows if f["form"] == "3" and f["filingDate"] >= cutoff]
    got = []
    for kind, f in want:
        acc = f["accessionNumber"].replace("-", "")
        doc = f["primaryDocument"].split("/")[-1]
        name = f"{cik}_{acc}{Path(doc).suffix}"
        url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/{doc}"
        if doc and fetch(url, OUT / name):
            got.append({"kind": kind, "file": name, "date": f["filingDate"], "url": url})
    return cik, got


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    SUBS.mkdir(parents=True, exist_ok=True)
    fortune = csv.DictReader(open(RAW.parent / "lists" / "fortune500.csv"))
    ciks = sorted({int(r["CIK"]) for r in csv.DictReader(open(RAW.parent / "lists" / "sp500.csv"))} | {34088}
                  | {int(r["cik"]) for r in fortune if r["cik"] and not r["status"]}
                  | {int(r["cik"]) for r in csv.DictReader(open(RAW.parent / "more_companies.csv")) if r["cik"]})
    cutoff = bulk_cutoff()
    with ThreadPoolExecutor(6) as ex:
        index = dict(ex.map(lambda c: company(c, cutoff), ciks))
    failed = [c for c, v in index.items() if v is None]
    (OUT / "index.json").write_text(json.dumps(index, indent=1))
    kinds = [f["kind"] for v in index.values() if v for f in v]
    print({k: kinds.count(k) for k in sorted(set(kinds))}, "companies failed:", failed)
    print("no vote filing:", [c for c, v in index.items() if not any(f["kind"] == "vote" for f in v or [])])


if __name__ == "__main__":
    main()
