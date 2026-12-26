#!/usr/bin/env python3
"""Build data/directors.json from the files in data/raw/ (no network access)."""
import csv
import html
import io
import json
import re
import unicodedata
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
FIL = RAW / "filings"
PREDECESSOR = {34088: 2115436}  # ExxonMobil filed under its old CIK until 2026
SAME_PERSON = {1786356: 1999598}  # Pina Albo files under two SEC IDs
ENTITY = re.compile(r"\b(L\.?L\.?C|L\.?L?\.?P|INC|CORP|TRUST|FUND|LTD|HOLDINGS|PARTNERS|ADVISORS|SPV-\d)\b", re.I)
SUFFIX = {"jr", "sr", "ii", "iii", "iv", "md", "phd", "dr", "mr", "ms", "mrs", "esq"}
PARTICLE = {"van", "von", "de", "del", "della", "der", "den", "la", "le", "st", "di", "da", "el", "al", "mac", "mc", "o"}
LEAVE = re.compile(r"resign|retire|step(?:ped|ping)? down|not (?:to )?stand|not (?:to )?seek|passed away|death of|"
                   r"depart|cease|will not be (?:nominated|standing)|conclu(?:de|sion of) (?:his|her|their) (?:service|term)", re.I)
BOARD = re.compile(r"\bboard\b|\bdirectors?\b", re.I)


def fold(s):
    s = unicodedata.normalize("NFKD", s.replace("ø", "o").replace("ł", "l"))
    return re.sub(r"[’'`]", "", "".join(c for c in s if not unicodedata.combining(c))).lower()


def tokens(name):
    return [t for t in re.findall(r"[a-z]+", fold(name)) if t not in SUFFIX]


def surname(edgar_name):
    """EDGAR names are 'SURNAME FIRST M'. Return the most telling surname token."""
    t = tokens(edgar_name)
    while len(t) > 2 and t[0] in PARTICLE:
        t = t[1:]
    return t[0] if t else ""


def word_set(text):
    """Words of a text, plus joined neighbours ('Hund-Mejean' -> 'hundmejean', 'de Leon' -> 'deleon')."""
    out = set()
    for t in {fold(text), fold(re.sub("([äöü])", lambda m: {"ä": "ae", "ö": "oe", "ü": "ue"}[m[1]], text))}:
        w = re.findall(r"[a-z]+", t)
        out.update(w)
        out.update(x + y for x, y in zip(w, w[1:]))
    return out


def same_person(edgar_name, words):
    """True if a filing's words name this person."""
    t = tokens(edgar_name)
    s = surname(edgar_name)
    if (s in words and len(s) > 1) or "".join(t[:2]) in words and t[0] in PARTICLE:
        return True
    return sum(x in words for x in t if len(x) > 2) >= 2


def full_match(edgar_name, words):
    """Stricter: surname and at least one given name (or its first three letters)."""
    t = tokens(edgar_name)
    s = surname(edgar_name)
    given = [x for x in t if x != s and x not in PARTICLE and len(x) > 1]
    return same_person(edgar_name, words) and any(
        g in words or any(len(w) > 2 and len(g) > 2 and w[:3] == g[:3] and w != s for w in words) for g in given)


def text_of(path):
    s = path.read_text("utf-8", "replace")
    s = re.sub(r"(?is)<(script|style|ix:header).*?</\1>", " ", s)
    s = re.sub(r"(?i)</?(p|div|tr|td|br|li|table)\b[^>]*>", " \n ", s)
    return re.sub(r"[ \xa0]+", " ", html.unescape(re.sub(r"<[^>]+>", "", s)))


NOT_NAME = re.compile(r"(?i)\b(votes?|total|proposals?|ratif\w+|approv\w+|advisory|elections?|shares?|class|common|directors?|"
                      r"nominees?|years?|compensation|stock|plan|say|auditors?|llp|for|against|withh\w+|abst\w+|broker|non|"
                      r"report|increase|amendment|the|reserve|policy|frequency|to|item|number|percent\w*|amended|york|identification|espp|texas)\b")


NATURAL_ORDER = {"David P McGlade", "Robert W. Sharps"}  # EDGAR names entered first-name-first


def nominees(path):
    """Names from the director-election table: a name followed by 2+ vote counts."""
    lines = [re.sub(r"[\s\u200b]+", " ", x).strip() for x in text_of(path).split("\n")]
    lines = [x for x in lines if x and not re.fullmatch(r"[%$().|*\-–—]+|\(?\w{1,2}[.)]", x)]
    out = []
    num = re.compile(r"\d[\d,]{3,}")
    for i, line in enumerate(lines):
        # "Jane Doe" / "1,234" / "5,678" on separate lines, or all on one line
        m = re.match(r"^(\D+?)[\s.…]+(\d[\d,]{3,})\s+(\d[\d,]{1,})\b", line)
        if m:
            name = m[1]
        elif sum(bool(num.fullmatch(x)) for x in lines[i + 1:i + 5]) >= 2 and num.fullmatch(lines[i + 1]):
            name = line
        else:
            continue
        name = re.sub(r"^\(?\w{1,2}[.)]\s+(?=[A-Z]\S+ )", "", name)
        name = re.sub(r"\([\w .]{1,3}\)|\*|^(?:Mr|Ms|Mrs|Dr)\.? ", "", name).strip(" ,.:")
        words = [w for w in re.split(r"[\s,]+", name) if w]
        if 2 <= len(words) <= 7 and max(len(w.strip(".")) for w in words[:-1]) > 1 and not NOT_NAME.search(name) and not re.search(r"\d", name) \
                and all(w[0].isupper() or w.lower() in PARTICLE for w in words):
            out.append(re.sub(r",? (?:M\.?D|Ph\.?D|D\.?Phil|CPA|J\.?D|Esq|M\.?P\.?H|M\.?B\.?A|DVM)\b\.?", "", name).strip(" ,"))
    return list(dict.fromkeys(out))


def date(s):
    return datetime.strptime(s, "%d-%b-%Y").date().isoformat()


def load_seats(companies):
    seats = defaultdict(list)
    for f in sorted(RAW.glob("*_form345.zip")):
        z = zipfile.ZipFile(f)
        rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8", errors="replace"), delimiter="\t")
        subs = {}
        for r in rd("SUBMISSION.tsv"):
            cik = PREDECESSOR.get(int(r["ISSUERCIK"]), int(r["ISSUERCIK"]))
            if cik in companies:
                subs[r["ACCESSION_NUMBER"]] = (cik, r)
        for o in rd("REPORTINGOWNER.tsv"):
            if o["ACCESSION_NUMBER"] in subs:
                cik, s = subs[o["ACCESSION_NUMBER"]]
                seats[cik, SAME_PERSON.get(int(o["RPTOWNERCIK"]), int(o["RPTOWNERCIK"]))].append({
                    "filed": date(s["FILING_DATE"]), "period": date(s["PERIOD_OF_REPORT"]),
                    "exit": s["NOT_SUBJECT_SEC16"].lower() in ("1", "true"),
                    "director": "Director" in o["RPTOWNER_RELATIONSHIP"],
                    "officer": "Officer" in o["RPTOWNER_RELATIONSHIP"],
                    "title": o["RPTOWNER_TITLE"], "name": o["RPTOWNERNAME"].strip()})
    return seats


def add_form3s(seats, index):
    for cik, files in index.items():
        for f in files:
            if f["kind"] != "form3":
                continue
            x = (FIL / f["file"]).read_text("utf-8", "replace")
            tag = lambda t, b: (re.search(rf"<{t}>\s*(?:<value>)?\s*([^<]*)", b) or [0, ""])[1].strip()
            if int(tag("issuerCik", x) or 0) != cik:
                continue  # the company filed as an owner of someone else's stock
            for b in re.findall(r"(?s)<reportingOwner>(.*?)</reportingOwner>", x):
                yes = lambda t: tag(t, b).lower() in ("1", "true")
                seats[cik, int(tag("rptOwnerCik", b))].append({
                    "filed": f["date"], "period": tag("periodOfReport", x), "exit": False,
                    "director": yes("isDirector"), "officer": yes("isOfficer"),
                    "title": tag("officerTitle", b), "name": html.unescape(tag("rptOwnerName", b))})


def grant_floor(live):
    """Start of the latest 10-day window in which half the board filed (annual grants)."""
    for d in sorted({e["period"] for v in live for e in v}, reverse=True):
        lo = (datetime.fromisoformat(d) - timedelta(10)).date().isoformat()
        if sum(any(lo <= e["period"] <= d for e in v) for v in live) >= len(live) / 2:
            return lo
    return None


def load_companies():
    """S&P 500 members plus the Fortune 500 companies that still exist, keyed by SEC ID (or 'x-name' without one)."""
    companies = {}
    for r in csv.DictReader(open(ROOT / "data" / "lists" / "sp500.csv")):
        c = companies.setdefault(int(r["CIK"]), {"name": re.sub(r"\s*\(Class \w\)", "", r["Security"]), "tickers": [],
                                                 "sector": r["GICS Sector"], "industry": r["GICS Sub-Industry"], "hq": r["Headquarters Location"], "sp500": True, "rank": None})
        c["tickers"].append(r["Symbol"])
    for r in csv.DictReader(open(ROOT / "data" / "lists" / "fortune500.csv")):
        if r["status"] == "no longer files":
            continue
        key = int(r["cik"]) if r["cik"] else "x-" + "-".join(re.findall(r"[a-z0-9]+", fold(r["name"])))
        c = companies.setdefault(key, {"name": r["name"], "tickers": [r["ticker"]] if r["ticker"] else [], "sector": r["sector"],
                                       "industry": r["industry"], "hq": r["hq"], "sp500": False, "rank": None})
        c["rank"] = c["rank"] or int(r["rank"])
    # Companies on neither list: from the market value and defense lists, plus a few added by hand
    for r in csv.DictReader(open(ROOT / "data" / "more_companies.csv")):
        key = int(r["cik"]) if r["cik"] else "x-" + "-".join(re.findall(r"[a-z0-9]+", fold(r["name"])))
        companies.setdefault(key, {"name": r["name"], "tickers": [r["ticker"]] if r["ticker"] else [], "sector": r["sector"],
                                   "industry": r["industry"], "hq": r["hq"], "sp500": False, "rank": None})
    for r in csv.DictReader(open(ROOT / "data" / "lists" / "top100.csv")):
        companies[int(r["cik"])]["valueRank"] = int(r["rank"])
    named = {c["name"]: c for c in companies.values()}
    for r in csv.DictReader(open(ROOT / "data" / "lists" / "defense.csv")):
        named[r["name"]]["defenseRank"] = int(r["sipri_rank"])
    return companies


CLASSES = re.compile(r"\bClass (?:I{1,3}|1|2|3)\b(?: [Dd]irector| [Nn]ominee)|(?i:\b(?:three|3)[- ]year terms?\b|terms? (?:expiring|expires?|ending|to expire) (?:at|in|on|with)[^.]{0,60}\b20(?:28|29)\b)")


def analyse():
    companies = load_companies()
    index = {PREDECESSOR.get(int(k), int(k)): v for k, v in json.loads((FIL / "index.json").read_text()).items()
             if int(k) not in PREDECESSOR}
    old = json.loads((FIL / "index.json").read_text())
    for o, n in PREDECESSOR.items():
        index[n] = index.get(n, []) + old.get(str(o), [])
    seats = load_seats(companies)
    add_form3s(seats, index)

    by, by_company = defaultdict(dict), defaultdict(dict)
    for (cik, pid), ev in seats.items():
        ev.sort(key=lambda e: (e["filed"], e["period"]))
        by_company[cik][pid] = ev
        if any(e["director"] for e in ev) and not ENTITY.search(ev[-1]["name"]):
            by[cik][pid] = ev

    kept, dropped, missing, info = [], [], [], {}
    for cik in companies:
        if not isinstance(cik, int):
            continue
        cand = by[cik]
        vote = None
        for f in sorted((f for f in index.get(cik) or [] if f["kind"] == "vote"), key=lambda f: f["date"], reverse=True):
            words = word_set(text_of(FIL / f["file"]))
            hits = {p for p, ev in cand.items() if same_person(ev[-1]["name"], words)}
            if len(hits) >= 3:
                vote = (f, hits)
                break
        active = {p for p, ev in cand.items() if ev[-1]["director"] and not ev[-1]["exit"]}
        floor = grant_floor([cand[p] for p in active]) if active else None
        fresh = {p for p in active if floor is None or cand[p][-1]["period"] >= floor}
        cut = (datetime.fromisoformat(vote[0]["date"]) - timedelta(200)).date().isoformat() if vote else ""
        recent = {p for p in active if cand[p][-1]["filed"] >= cut}
        # On a staggered board only one class is elected each year, so the vote table is not the whole board
        classes = bool(vote) and CLASSES.search(re.sub(r"\s+", " ", text_of(FIL / vote[0]["file"])))
        staggered = bool(vote) and (bool(classes) or len(vote[1] & recent) < 0.6 * max(1, len(recent)))
        exits = defaultdict(list)
        for f in index.get(cik) or []:
            if f["kind"] == "change" and (not vote or f["date"] >= vote[0]["date"]):
                for s in re.split(r"(?<=[a-z)\d][.;])\s+(?=[A-Z])|\n\s*\n", text_of(FIL / f["file"])):
                    if LEAVE.search(s) and BOARD.search(s):
                        w = set(re.findall(r"[a-z]+", fold(s)))
                        for p in active:
                            if surname(cand[p][-1]["name"]) in w:
                                exits[p].append((f["date"], f["url"], re.sub(r"\s+", " ", s).strip()[:400]))
        for p, ev in cand.items():
            last, first_dir = ev[-1], next(e["filed"] for e in ev if e["director"])
            if last["exit"]:
                why = "exit flag"
            elif not last["director"]:
                why = "no longer reports as director"
            elif vote and p in vote[1]:
                why = None
                basis = "elected"
            elif vote and first_dir >= vote[0]["date"]:
                why, basis = None, "appointed after meeting"
            elif vote and not staggered:
                why = "not in latest election"
            elif p in fresh:
                why, basis = None, "recent filing"
            else:
                why = "stale filing"
            row = {"cik": cik, "pid": p, "name": last["name"], "lastFiled": last["filed"], "officer": last["officer"], "title": last["title"]}
            if why:
                dropped.append({**row, "why": why})
            else:
                kept.append({**row, "basis": basis, "exits": exits.get(p, [])})
        if vote:
            for n in nominees(FIL / vote[0]["file"]):
                nw = word_set(n)
                if not any(full_match(ev[-1]["name"], nw) or (surname(ev[-1]["name"]) in nw and sum(surname(e[-1]["name"]) in nw for e in cand.values()) == 1 and not any(full_match(e[-1]["name"], nw) for (c2, _), e in seats.items() if c2 == cik)) for ev in cand.values()):
                    missing.append({"cik": cik, "name": n, "url": vote[0]["url"]})
            # insiders who file only as officers but were voted on
            flat = re.sub(r"[\s\u200b|]+", " ", text_of(FIL / vote[0]["file"]))
            before = [word_set(" ".join(flat[max(0, m.start() - 45):m.start()].split()[-5:]))
                      for m in re.finditer(r"(?<![\d,.])\d[\d,.]{4,}", flat)]
            for p, ev in by_company[cik].items():
                if p in cand or ENTITY.search(ev[-1]["name"]) or ev[-1]["exit"]:
                    continue
                # A window that already names an elected director is not a relative with the same name
                if any(full_match(ev[-1]["name"], w) and not any(full_match(cand[q][-1]["name"], w) for q in vote[1]) for w in before):
                    missing.append({"cik": cik, "name": tidy(ev[-1]["name"]), "url": vote[0]["url"]})
        info[cik] = {"vote": vote and vote[0], "staggered": staggered,
                     "changes": [f for f in index.get(cik) or [] if f["kind"] == "change" and (not vote or f["date"] >= vote[0]["date"])]}
    return companies, seats, kept, dropped, missing, info


def tidy(name):
    """'MCNABB FREDERICK WILLIAM III' -> 'Frederick William McNabb III'."""
    w = name.replace(",", " ").split()
    suffix = [x for x in w if x.lower().strip(".") in SUFFIX - {"md", "phd", "dr", "mr", "ms", "mrs", "esq"}]
    w = [x for x in w if x.lower().strip(".") not in SUFFIX]
    natural = name in NATURAL_ORDER
    if not natural and len(w) > 1:
        n = 1
        while n < len(w) - 1 and w[n - 1].lower() in PARTICLE:
            n += 1
        w = w[n:] + w[:n]

    def case(x):
        if x.isupper() and len(x.strip(".")) > 1 or x.islower():
            x = x.lower()
            x = re.sub(r"(^|[-'’])([a-z])", lambda m: m[1] + m[2].upper(), x)
            x = re.sub(r"^Mc([a-z])", lambda m: "Mc" + m[1].upper(), x)
        return x + "." if len(x) == 1 else x
    fix = {"jr": "Jr.", "sr": "Sr."}
    return " ".join([case(x) for x in w] + [fix.get(x.lower().strip("."), x.upper().strip(".")) for x in suffix])


def slug(name):
    return "n-" + "-".join(tokens(name))


def main():
    companies, seats, kept, dropped, missing, info = analyse()
    over = json.loads((ROOT / "data" / "overrides.json").read_text())
    by_ticker = {t: c for c, v in companies.items() for t in [v["name"], *v["tickers"]]}  # name for companies without a ticker
    notes = []
    gone_since = [r["name"] for r in csv.DictReader(open(ROOT / "data" / "lists" / "fortune500.csv")) if r["status"] == "no longer files"]

    def find(rows, o, quiet=False):
        want = [w.lower() for w in o["match"].split()]
        hit = [r for r in rows if r["cik"] == by_ticker[o["ticker"]] and all(w in fold(r["name"]) for w in want)]
        if len(hit) != 1 and not quiet:
            notes.append(f"override matched {len(hit)}: {o['ticker']} {o['match']} {[h['name'] for h in hit]}")
        return hit[0] if len(hit) == 1 else None

    def depart(o, quiet=False):
        r = find(kept, o, quiet)
        if r:
            if (r["lastFiled"] or "") > o["date"]:
                notes.append(f"{o['ticker']} {r['name']} filed on {r['lastFiled']}, after leaving on {o['date']}: check for a return")
            kept.remove(r)
            dropped.append({**r, "why": f"left {o['date']}"})
        return r

    later = [o for o in over["departed"] if not depart(o, quiet=True)]
    officers = [{"cik": c, "pid": p, "name": ev[-1]["name"], "lastFiled": ev[-1]["filed"], "officer": ev[-1]["officer"],
                 "title": ev[-1]["title"]} for (c, p), ev in seats.items()]
    on = lambda c, p: any(k["cik"] == c and k["pid"] == p for k in kept)
    for o in over["keep"]:
        r = find(officers, o)
        if r and not on(r["cik"], r["pid"]):
            kept.append({**r, "basis": "proxy statement or 8-K"})
    for cik, names in over["trustees"].items():
        for m in names:
            r = find(officers, {"ticker": companies[int(cik)]["tickers"][0], "match": m})
            if r:
                kept.append({**r, "basis": "proxy statement or 8-K"})

    # Elected nominees who never ticked "director" on an insider filing
    everyone = {}
    for (c, p), ev in seats.items():
        everyone.setdefault(p, ev[-1]["name"])
    gone = {(d["cik"], d["pid"]) for d in dropped if d["why"].startswith("left") or d["why"] == "exit flag"}
    seen = set()
    for m in missing + [{"cik": by_ticker[a["ticker"]], "name": a["name"], "add": True} for a in over.get("add", [])]:
        if str(m["cik"]) in over["ignore_nominees"]:
            continue
        w = word_set(m["name"])
        same = [p for (c, p), ev in seats.items() if c == m["cik"] and not ENTITY.search(ev[-1]["name"]) and full_match(ev[-1]["name"], w)]
        t = tokens(m["name"])
        other = [p for p, n in everyone.items() if not ENTITY.search(n) and full_match(n, w) and {t[0], t[-1]} <= word_set(n)]
        pid = same[0] if len(same) == 1 else other[0] if len(other) == 1 else slug(m["name"])
        if on(m["cik"], pid) or (m["cik"], pid) in gone or (m["cik"], pid) in seen:
            continue
        seen.add((m["cik"], pid))
        kept.append({"cik": m["cik"], "pid": pid, "name": m["name"], "nice": m["name"], "lastFiled": None, "officer": bool(same),
                     "title": seats[m["cik"], pid][-1]["title"] if same and pid == same[0] else "", "basis": "proxy statement or 8-K" if m.get("add") else "elected"})

    # Directors known only from a vote table are added late, so their departures are applied here
    for o in later:
        depart(o)
    known = {(by_ticker[o["ticker"]], w.lower()) for k in ("leaving", "departed") for o in over[k] for w in o["match"].split()}
    for k in kept:
        if k["lastFiled"] or k["basis"] != "elected" or not isinstance(k["cik"], int):
            continue
        t = tokens(k["name"])
        if (k["cik"], t[-1]) in known:
            continue
        for f in info[k["cik"]]["changes"]:
            for s in re.split(r"(?<=[a-z)\d][.;])\s+(?=[A-Z])|\n\s*\n", text_of(FIL / f["file"])):
                if LEAVE.search(s) and BOARD.search(s) and {t[0], t[-1]} <= set(re.findall(r"[a-z]+", fold(s))):
                    notes.append(f"{k['name']} may have left {companies[k['cik']]['name']}: {f['date']} {f['url']}")

    for o in over["leaving"]:
        r = find(kept, o)
        if r:
            r["leaving"] = o["date"]

    # Boards read from company websites and annual reports, for companies whose directors file no insider forms.
    # "person" is the SEC ID of a director already known from another board, confirmed from the biography.
    key_of = {v["name"]: c for c, v in companies.items()}
    for b in json.loads((ROOT / "data" / "private_boards.json").read_text()):
        cik = key_of[b["company"]]
        companies[cik]["coverage"] = b["coverage"]
        kept = [k for k in kept if k["cik"] != cik]
        for m in b["directors"]:
            kept.append({"cik": cik, "pid": m.get("person") or slug(m["name"]), "name": m["name"], "nice": m["name"], "lastFiled": None,
                         "officer": m["executive"], "title": "", "basis": b["basis"], **({"leaving": m["leaving"]} if m.get("leaving") else {})})

    # Prefer the nicely formatted name from a vote table
    nice = {}
    for cik in companies:
        v = info.get(cik, {}).get("vote")
        rows = [k for k in kept if k["cik"] == cik]
        for n in nominees(FIL / v["file"]) if v else []:
            hit = [k for k in rows if full_match(k["name"], word_set(n))]
            swapped = re.fullmatch(r"([^,]+), (?!Jr|Sr|I)(.+)", n)
            n = f"{swapped[2]} {swapped[1]}" if swapped else n
            if len(hit) == 1 and not n.isupper():
                nice.setdefault(hit[0]["pid"], Counter())[n] += 1
    people = {}
    for k in kept:
        best = nice.get(k["pid"])
        people.setdefault(k["pid"], k.get("nice") or (best.most_common(1)[0][0] if best else tidy(k["name"])))
    people = {p: n.replace("O. Sullivan", "O'Sullivan") for p, n in people.items()}
    pid = lambda p: f"p{p}" if isinstance(p, int) else p
    cid = lambda c: f"c{c}" if isinstance(c, int) else c
    n_seats, size = Counter(k["pid"] for k in kept), Counter(k["cik"] for k in kept)

    shared = defaultdict(list)
    boards = defaultdict(list)
    for k in kept:
        boards[k["pid"]].append(cid(k["cik"]))
    for p, cs in boards.items():
        for i, a in enumerate(sorted(cs)):
            for b in sorted(cs)[i + 1:]:
                shared[a, b].append(pid(p))
    out = {
        "meta": {"asOf": datetime.now().date().isoformat(), "scope": "S&P 500, 2026 Fortune 500, top 100 US companies by market value, US companies in the SIPRI arms Top 100, plus Shopify and OpenAI",
                 "source": "SEC Forms 3/4/5, Item 5.07 and 5.02 8-Ks, proxy statements; company websites for companies that do not file with the SEC",
                 "fortune500NotCovered": gone_since,
                 "counts": {"companies": len(companies), "people": len(people), "seats": len(kept),
                            "connectors": sum(v > 1 for v in n_seats.values()), "companyLinks": len(shared)}},
        "companies": [{"id": cid(c), "cik": c if isinstance(c, int) else None, "name": v["name"],
                       "ticker": v["tickers"][0] if v["tickers"] else None, "sp500": v["sp500"], "fortuneRank": v["rank"],
                       "valueRank": v.get("valueRank"), "defenseRank": v.get("defenseRank"), "sector": v["sector"],
                       "industry": v["industry"], "hq": v["hq"], "boardSize": size[c],
                       "coverage": v.get("coverage", "full")}
                      for c, v in sorted(companies.items(), key=lambda x: x[1]["name"])],
        "people": [{"id": pid(p), "name": n, "seats": n_seats[p]} for p, n in sorted(people.items(), key=lambda x: (-n_seats[x[0]], x[1]))],
        "seats": [{"person": pid(k["pid"]), "company": cid(k["cik"]), "executive": k["officer"],
                   **({"title": k["title"]} if k["officer"] and k["title"] and "remark" not in k["title"].lower() else {}),
                   "basis": k["basis"], **({"lastFiled": k["lastFiled"]} if k["lastFiled"] else {}),
                   **({"leaving": k["leaving"]} if k.get("leaving") else {})}
                  for k in sorted(kept, key=lambda k: (companies[k["cik"]]["name"], people[k["pid"]]))],
        "companyLinks": [{"source": a, "target": b, "people": ps} for (a, b), ps in sorted(shared.items(), key=lambda x: -len(x[1]))],
    }
    (ROOT / "data" / "directors.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    (RAW / "dropped.json").write_text(json.dumps([{**d, "cik": companies[d["cik"]]["name"]} for d in dropped], indent=1))
    print(json.dumps(out["meta"]["counts"]))
    for n in notes:
        print("NOTE", n)
    return out


if __name__ == "__main__":
    main()
