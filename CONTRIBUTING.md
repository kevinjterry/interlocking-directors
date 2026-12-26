# Contributing

Thanks for helping. Corrections to the data are as welcome as code.

## Report a mistake

Boards change often, so some seats will be out of date. Use a “Report an error” link on the site, or open an issue,
with a link to a filing or company page that shows the right answer. You don't need to touch the code.

Please stick to public information about someone's role on a board, and leave out personal details.

## Run the site

You need Node 22.18 or newer.

```sh
git clone https://github.com/kevinjterry/interlocking-directors.git
cd interlocking-directors
npm install
npm run dev        # work on it locally
npm test           # check the network code and the data
npm run format     # tidy the code
npm run build      # write the finished site to dist/
```

To open it on a phone, run `npm run dev -- --host` and use the “Network” address while on the same Wi-Fi.

## Find your way around

The site is plain TypeScript with no framework. It loads one data file, `public/data/boards.json`.

| File | What it does |
|---|---|
| `src/data.ts` | Reads the data file |
| `src/graph.ts` | Links, distances and routes |
| `src/layout.ts`, `src/map.ts` | Placing and drawing the squares |
| `src/panel.ts`, `src/search.ts` | The side panel and search boxes |
| `src/phone.ts` | The screens only phones have |
| `src/parts.ts` | Pieces the panel and phone screens share |
| `src/ripple.ts` | The ripple's controls |
| `src/facts.ts` | The rotating facts |
| `src/sources.ts` | The sources page |

## Before you open a pull request

- Run `npm test` and `npm run build`. The build stops if the finished site contains an email address, a home folder
  path or an access token.
- Keep the site free of analytics, cookies and requests to other hosts. The security headers in `public/_headers`
  block outside requests on hosts that support that file.
- Describe links neutrally. A shared director isn't evidence of wrongdoing or of dealings between two companies.

## Update the data

`public/data/boards.json` is generated, so don't edit it by hand. Change one of these files instead, then rebuild:

| File | What it holds |
|---|---|
| `data/overrides.json` | Corrections made by reading filings, such as directors who have left |
| `data/private_boards.json` | Boards of companies that insider filings don't fully cover, each with its source |
| `data/more_companies.csv` | Companies added beyond the published lists |
| `data/industries.json` | Which standard industry each company belongs to |
| `data/sources.json` | General sources shown on the sources page |

Rebuilding needs Python 3 and the two things below. If you can't rebuild, send the source file change on its own and
say so in the pull request.

**1. The company lists.** The rankings belong to their publishers, so they aren't in this repository. Get them from
the links in the [README](README.md#sources) and save them in `data/lists/` with these columns:

| File | Columns |
|---|---|
| `sp500.csv` | as published by DataHub |
| `fortune500.csv` | `rank,name,cik,ticker,sector,industry,hq,status` |
| `top100.csv` | `rank,name,ticker,cik,market_value_usd` |
| `defense.csv` | `sipri_rank,name` |

**2. A contact for the SEC.** The SEC asks automated tools to say who is running them. Put a contact in a file called
`.sec_contact`, such as `interlocking-directors you@example.com`. Git ignores that file, and it's sent only to the SEC.

Then run these in order:

```sh
python3 scripts/fetch_sec.py        # download insider filings, by quarter
python3 scripts/fetch_filings.py    # download votes and board changes
python3 scripts/build.py            # work out who sits where
python3 scripts/check.py            # compare the result with the votes
python3 scripts/build_web.py        # write public/data/boards.json
```

Downloads are kept in `data/raw/`. To look for newer filings, delete `data/raw/submissions/` first. A few
dates are written into `scripts/fetch_filings.py` and `src/data.ts`, so check those when refreshing everything.

## License

By contributing, you agree that your work is shared under the [MIT License](LICENSE).
