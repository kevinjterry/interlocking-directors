# Interlocking Directors

![The map, with each company as a square colored by sector and a line for every shared director](docs/screenshot.png)

**[interlockingdirectors.com](https://interlockingdirectors.com)**

An interactive map showing how major US companies connect through shared board members, known as
[interlocking directorates](https://en.wikipedia.org/wiki/Interlocking_directorate).

Each square is a company, and every line means the same person sits on both boards. Click any company to see its
board, search for a specific person, find the shortest path between two companies, or watch a company's reach
ripple outward. You can also filter by sector, defense contractors, same-industry ties, or connections made by
a company's own executives.

The map covers the S&P 500, the 2026 Fortune 500, the 100 most valuable US companies, the US companies in the
world's 100 largest arms sellers, and a handful of others.

## What it doesn't show

Sharing a director is common and usually legal. A line on this map isn't proof of influence, wrongdoing, or
any business dealings between the two companies. Boards also change often, so a few seats might be outdated or
missing. Always double-check a company's official filings before relying on this data.

If you see a mistake, use the "Report an error" link on the site, or open an issue with a link to the filing.

To run the site yourself or help improve it, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy

- The site makes no requests to other hosts and has no analytics, cookies or stored data.

## Sources

The site's sources page lists every source, including one for each board that was looked up manually. The main ones:

- **Boards:** the SEC's [insider transactions data sets](https://www.sec.gov/data-research/sec-markets-data/insider-transactions-data-sets)
  and [EDGAR filings](https://www.sec.gov/edgar/search/)
- **Company lists:** [Fortune 500](https://fortune.com/ranking/fortune500/),
  [S&P 500](https://github.com/datasets/s-and-p-500-companies),
  [largest US companies by market value](https://companiesmarketcap.com/usa/largest-companies-in-the-usa-by-market-cap/)
  and the [SIPRI Top 100](https://www.sipri.org/sites/default/files/2026-12/fs_2612_top_100_2025.pdf) arms sellers

## License

The code is under the [MIT License](LICENSE). The fonts, [Gloock](https://fonts.google.com/specimen/Gloock) and
[Epilogue](https://fonts.google.com/specimen/Epilogue), are under the SIL Open Font License, with copies in
`public/licenses/`. Neither license covers third-party rankings, which belong to their publishers.
