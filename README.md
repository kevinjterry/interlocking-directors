# Interlocking Directors

**The network behind America’s biggest companies.**

![The map, with each company as a dot colored by sector and a line for every shared director](docs/screenshot.png)

An interactive map of how large US companies connect through shared directors, known as
[interlocking directorates](https://en.wikipedia.org/wiki/Interlocking_directorate).

Each dot is a company. A line means the same person sits on both boards. You can open a company to see its
board, search for a person, find the shortest chain between two companies, or watch one company's reach ripple
outward. You can also highlight a sector, defense contractors, links between companies in the same industry, or
the links made by a company's own executives.

It covers the S&P 500, the 2026 Fortune 500, the 100 most valuable US companies, the US companies among the
world's 100 largest arms sellers, and a few more.

## What it doesn't show

Two companies sharing a director is common and usually legal. A line isn't evidence of influence, of
wrongdoing, or of any dealings between the companies. Boards change often, and a few seats will be wrong or
missing, so check the company's own filings before relying on one. Corrections are welcome: use a
“Report an error” link on the site, or open an issue with a link to the filing.

## Run it

You need Node 22.18 or newer.

```sh
git clone https://github.com/kevinjterry/interlocking-directors.git
cd interlocking-directors
npm install
npm run dev      # work on it locally
npm test         # check the network code and the data
npm run build    # write the finished site to dist/
```

The site is plain TypeScript with no framework. `public/data/boards.json` holds the data it loads.

| File | What it does |
|---|---|
| `src/graph.ts` | Links, distances and routes |
| `src/layout.ts`, `src/map.ts` | Placing and drawing the dots |
| `src/ripple.ts` | The ripple's controls |
| `src/panel.ts`, `src/search.ts`, `src/facts.ts` | The side panel, search boxes and rotating facts |
| `src/sources.ts` | The sources page |

## Deploy it

It's a static site, so any static host works. On [Railway](https://docs.railway.com/websites), create a
**Website** from the GitHub repository, or run `railway up --website`. It needs no variables, secrets or
database.

## Privacy

- The site makes no requests to other hosts and has no analytics, cookies or stored data. The security headers
  in `public/_headers` enforce the first part on hosts that support that file, including Railway.
- `npm run build` fails if the finished site contains an email address, a home folder path or an access token.
- `.gitignore` and `.railwayignore` keep local settings, the SEC contact address and raw downloads out of the
  repository and out of uploads.

## Sources

The site's sources page lists every source, including one for each board that was looked up by hand. The main ones:

- **Boards:** the SEC's [insider transactions data sets](https://www.sec.gov/data-research/sec-markets-data/insider-transactions-data-sets)
  and [EDGAR filings](https://www.sec.gov/edgar/search/)
- **Company lists:** [Fortune 500](https://fortune.com/ranking/fortune500/),
  [S&P 500](https://github.com/datasets/s-and-p-500-companies),
  [largest US companies by market value](https://companiesmarketcap.com/usa/largest-companies-in-the-usa-by-market-cap/)
  and the [SIPRI Top 100](https://www.sipri.org/sites/default/files/2026-12/fs_2612_top_100_2025.pdf) arms sellers

## Rebuild the data

The scripts need only Python 3.

**Company lists.** The rankings belong to their publishers, so they aren't in this repository. Get them from the
links above and save them in `data/lists/`:

| File | Columns |
|---|---|
| `sp500.csv` | as published by DataHub |
| `fortune500.csv` | `rank,name,cik,ticker,sector,industry,hq,status` |
| `top100.csv` | `rank,name,ticker,cik,market_value_usd` |
| `defense.csv` | `sipri_rank,name` |

**SEC contact.** The SEC asks automated tools to say who is running them. Put a contact in `.sec_contact`, which
Git ignores, such as `interlocking-directors you@example.com`. It's sent only to the SEC.

```sh
python3 scripts/fetch_sec.py        # insider filings, by quarter
python3 scripts/fetch_filings.py    # votes and board changes; delete data/raw/submissions/ first to refresh
python3 scripts/build.py            # work out who sits where
python3 scripts/check.py
python3 scripts/build_web.py        # write public/data/boards.json
```

`data/industries.json` sorts companies into standard industries. `data/overrides.json` holds corrections made by
reading filings, and `data/private_boards.json` holds the boards of companies that insider filings don't cover.

## License

The code is under the [MIT License](LICENSE). The fonts, [Gloock](https://fonts.google.com/specimen/Gloock) and
[Epilogue](https://fonts.google.com/specimen/Epilogue), are under the SIL Open Font License, with copies in
`public/licenses/`. Neither license covers third-party rankings, which belong to their publishers.
