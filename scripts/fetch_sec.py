#!/usr/bin/env python3
"""Download recent SEC insider-transaction data sets (Forms 3/4/5) to data/raw/.

Usage: python3 scripts/fetch_sec.py [quarters]

The SEC requires automated clients to declare a contact: put it in .sec_contact
(not committed) or set SEC_USER_AGENT.
"""
import os
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from urllib.parse import urljoin, urlparse

PAGE = "https://www.sec.gov/data-research/sec-markets-data/insider-transactions-data-sets"
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"


def contact():
    """The contact the SEC asks automated clients to send: SEC_USER_AGENT, or the first line of .sec_contact."""
    saved = Path(__file__).resolve().parent.parent / ".sec_contact"
    ua = os.environ.get("SEC_USER_AGENT") or (saved.read_text().strip() if saved.exists() else "")
    if "@" not in ua:
        sys.exit('The SEC needs a contact: put "your-project you@example.com" in .sec_contact, or set SEC_USER_AGENT.')
    return ua


def get(url, user_agent):
    if urlparse(url).hostname != "www.sec.gov":
        sys.exit(f"Refusing to contact a host other than www.sec.gov: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": user_agent})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code} for {url}")


def main():
    user_agent = contact()
    quarters = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    RAW.mkdir(parents=True, exist_ok=True)

    html = get(PAGE, user_agent).decode("utf-8", "replace")
    links = {}
    for href in re.findall(r'href="([^"]+_form345\.zip)"', html):
        m = re.search(r"(\d{4}q[1-4])_form345\.zip$", href)
        if m:
            links[m.group(1)] = urljoin(PAGE, href)
    if not links:
        sys.exit("No data set links found; the SEC page layout may have changed.")

    for quarter in sorted(links, reverse=True)[:quarters]:
        dest = RAW / f"{quarter}_form345.zip"
        if dest.exists() and zipfile.is_zipfile(dest):
            print(f"{quarter}: already downloaded")
            continue
        time.sleep(0.5)
        tmp = dest.with_suffix(".part")
        tmp.write_bytes(get(links[quarter], user_agent))
        if not zipfile.is_zipfile(tmp):
            tmp.unlink()
            sys.exit(f"{quarter}: response was not a zip file")
        tmp.replace(dest)
        print(f"{quarter}: {dest.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
