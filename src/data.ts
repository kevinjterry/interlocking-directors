// The board data, turned from compact rows into linked objects.

export const SECTORS = [
  // The order around the ring. Neighbouring colours were checked for colour-blind separation, so keep it.
  'Financials',
  'Energy',
  'Industrials',
  'Materials',
  'Health Care',
  'Utilities',
  'Consumer Discretionary',
  'Consumer Staples',
  'Real Estate',
  'Information Technology',
  'Communication Services',
];
export const SHORT_SECTORS = [
  'Financials',
  'Energy',
  'Industrials',
  'Materials',
  'Health',
  'Utilities',
  'Discretionary',
  'Staples',
  'Real estate',
  'Tech',
  'Comms',
];

export interface Company {
  name: string;
  ticker: string;
  /** Position in SECTORS */
  sector: number;
  industry: string;
  /** The standard industry it belongs to, for comparing companies */
  field: string;
  hq: string;
  sp500: boolean;
  /** Ranks are 0 when the company isn't on that list */
  fortuneRank: number;
  valueRank: number;
  armsRank: number;
  coverage: 'full' | 'partial' | 'none';
  cik: number;
  // Worked out for the list being shown
  seats: Seat[];
  links: Map<Company, Link>;
  averageDistance: number;
  x: number;
  y: number;
  radius: number;
}
export interface Person {
  id: string;
  name: string;
  seats: Seat[];
}
export interface Seat {
  person: Person;
  company: Company;
  executive: boolean;
  leaving: boolean;
  /** Seen in filings, but not in the company's latest vote results */
  notInVote: boolean;
  /** From an older or unconfirmed list */
  unconfirmed: boolean;
  title: string;
}
/** Two companies and the directors they share */
export interface Link {
  a: Company;
  b: Company;
  people: Person[];
}
export interface Source {
  id?: string;
  group: string;
  title: string;
  by: string;
  url: string;
  used: string;
  read: string;
}
type CompanyRow = [
  string,
  string,
  string,
  string,
  string,
  number,
  number,
  Company['coverage'],
  number,
  number,
  number,
  string,
];
export interface BoardFile {
  asOf: string;
  notCovered: string[];
  sources: Source[];
  boardSources: [company: number, url: string, asOf: string][];
  companies: CompanyRow[];
  people: [id: string, name: string][];
  seats: [person: number, company: number, flags: number, title: string][];
}
export interface Boards {
  asOf: string;
  notCovered: string[];
  companies: Company[];
  people: Person[];
  seats: Seat[];
  /** Boards that were read somewhere other than the SEC's data */
  ownSource: Map<Company, { url: string; asOf: string }>;
}

export async function loadFile(): Promise<BoardFile> {
  const response = await fetch('./data/boards.json');
  if (!response.ok) throw new Error(`Board data: HTTP ${response.status}`);
  return response.json();
}

export function readBoards(file: BoardFile): Boards {
  const companies = file.companies.map(
    ([
      name,
      ticker,
      sector,
      industry,
      hq,
      sp500,
      fortuneRank,
      coverage,
      cik,
      valueRank,
      armsRank,
      field,
    ]): Company => ({
      name,
      ticker,
      sector: SECTORS.indexOf(sector),
      industry,
      field,
      hq,
      sp500: !!sp500,
      fortuneRank,
      valueRank,
      armsRank,
      coverage,
      cik,
      seats: [],
      links: new Map(),
      averageDistance: 0,
      x: 0,
      y: 0,
      radius: 0,
    }),
  );
  const people = file.people.map(([id, name]): Person => ({ id, name, seats: [] }));
  const seats = file.seats.map(([person, company, flags, title]): Seat => ({
    person: people[person],
    company: companies[company],
    executive: !!(flags & 1),
    leaving: !!(flags & 2),
    notInVote: !!(flags & 4),
    unconfirmed: !!(flags & 8),
    title,
  }));
  const ownSource = new Map(file.boardSources.map(([i, url, asOf]) => [companies[i], { url, asOf }]));
  return { asOf: file.asOf, notCovered: file.notCovered, companies, people, seats, ownSource };
}

export const edgarUrl = (cik: number) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=&dateb=&owner=exclude&count=40`;

/** When each ranking is from. Update these with the lists. */
export const RANKED = {
  fortune: '2026',
  fortuneMonth: 'June 2026',
  value: 'December 26, 2026',
  arms: '2025',
};

/** Shown with the data, so nobody takes a link for an accusation */
export const MEANING =
  'Sharing a director is common and usually legal. A link here isn’t evidence of wrongdoing, or of any dealings between the companies. Most people listed sit on only one of these boards.';

export const REPOSITORY = 'https://github.com/kevinjterry/interlocking-directors';
/** Opens a new GitHub issue, already titled */
export const reportUrl = (subject: string) =>
  REPOSITORY +
  '/issues/new?' +
  new URLSearchParams({
    title: `Correction: ${subject}`,
    body: 'What’s wrong:\n\nLink to a filing or company page that shows it:\n',
  });
