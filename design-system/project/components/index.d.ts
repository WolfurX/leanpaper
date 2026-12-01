import type * as React from 'react';

/* lean paper: the props of every component in components/bundle.js (window.LeanPaper).
   Every string is display-ready. The components format nothing: amounts, dates and ages
   arrive as the app's own formatters print them ("$33.56", "Fri, Dec 4", "12 s ago"). */

export interface BrandMarkProps {
  /** Height of the mark in px; the wordmark follows at three quarters of it. @default 32 */
  size?: number;
  /** Show the live wordmark "lean paper" beside the mark. @default true */
  wordmark?: boolean;
  /** Show the mark. Set false for the wordmark alone. @default true */
  mark?: boolean;
  /** Address of the mark file. Default: the mark uploaded to this system (asset group Logo). Outside this system pass your own copy of assets/Logo/mark.svg. */
  src?: string;
  /** Make it a link to this address. */
  href?: string;
  className?: string;
  style?: React.CSSProperties;
}
/** The provisional mark and the live wordmark "lean paper". */
export declare function BrandMark(props: BrandMarkProps): React.ReactElement;

export interface SlipProps {
  /** What is printed on the paper. Everything inside reads paper colours: ink text, slip-muted labels, slip-edge borders. */
  children?: React.ReactNode;
  /** Element to render. @default "div" */
  as?: keyof React.JSX.IntrinsicElements;
  className?: string;
  style?: React.CSSProperties;
}
/** The paper surface: slip ground, ink text, square corners, serrated top and bottom edge. */
export declare function Slip(props: SlipProps): React.ReactElement;

export interface SentenceProps {
  /** The asset named in the sentence. @default "BTC" */
  asset?: string;
  /** First blank: the side, as printed. */
  side: 'above' | 'below';
  /** Second blank: the strike, as printed ("$62,000"). */
  strike: string;
  /** Third blank: the date, as printed ("Fri, Dec 4"). */
  date: string;
  /** Fourth blank: the amount put in, as printed ("$10"). */
  amount: string;
  /** The marked figure: what the amount becomes if right ("$33.56"). */
  gets: string;
  /** The quote is loading: the figure loses its mark and goes muted. @default false */
  pending?: boolean;
  onSide?: () => void;
  onStrike?: () => void;
  onDate?: () => void;
  onAmount?: () => void;
  className?: string;
}
/** The form before signing: one sentence with four blanks and the marked figure. Place it inside a Slip. */
export declare function Sentence(props: SentenceProps): React.ReactElement;

export interface LineItem {
  /** Left side, muted ("Fee"). */
  label: React.ReactNode;
  /** Right side, right-aligned ("2% of the profit, $0.48"). */
  value: React.ReactNode;
  /** A smaller muted line under the value: the source, its age, a condition. */
  note?: React.ReactNode;
}
export interface LineItemsProps {
  items: LineItem[];
  className?: string;
}
/** Label and value rows, amounts right-aligned. Works on a Slip and on the desk. */
export declare function LineItems(props: LineItemsProps): React.ReactElement;

export interface StampProps {
  /** Which stamp. @default "paid" */
  kind?: 'paid' | 'lost' | 'void';
  /** "md" on a receipt, "sm" on a position stub. @default "md" */
  size?: 'md' | 'sm';
  /** Replace the word. Type it in capitals; the stamp does not transform case. */
  children?: React.ReactNode;
  className?: string;
}
/** The stamp on a settled receipt: PAID, LOST or VOID. On paper only. */
export declare function Stamp(props: StampProps): React.ReactElement;

export interface ReceiptProps {
  /** open: settles later. won: paid. lost: stake gone, LEAN minted. void: no valid price, stake refunded. @default "open" */
  state?: 'open' | 'won' | 'lost' | 'void';
  /** @default "BTC" */
  asset?: string;
  side: 'above' | 'below';
  /** As printed ("$62,000"). */
  strike: string;
  /** As printed ("Fri, Dec 4"). */
  date: string;
  /** What was put in, as printed ("$10"). Printed in the sentence, and in the big line of a lost or void receipt. */
  stake: string;
  /** The payout, as printed ("$33.56"). The big line of an open receipt ("$33.56 if right") and of a won one ("Won $35.37"). */
  figure?: string;
  /** The line under the wordmark ("Opened Nov 28, 06:18 UTC"). */
  opened?: string;
  /** The line items: what was put in, the fee, what was reserved, when and on what it settles. */
  items?: LineItem[];
  /** Whole LEAN minted by a lost receipt, as printed ("110"). Shown with a plus sign, the way a shop receipt shows points. */
  lean?: string;
  /** One line under the LEAN figure. */
  leanNote?: React.ReactNode;
  /** The transaction signature, printed in full at the foot. */
  signature?: string;
  /** Label above the signature. @default "Signature" */
  signatureLabel?: string;
  /** Play the feed-out once on mount. Only for the receipt that was just signed. @default false */
  feed?: boolean;
  /** Extra blocks between the line items and the signature. */
  children?: React.ReactNode;
  className?: string;
}
/** The slip after signing: the printed sentence, the big line, the line items, the signature. A settled receipt carries a Stamp. */
export declare function Receipt(props: ReceiptProps): React.ReactElement;

export interface PositionStubProps {
  /** @default "open" */
  state?: 'open' | 'won' | 'lost' | 'void';
  /** @default "BTC" */
  asset?: string;
  side: 'above' | 'below';
  strike: string;
  /** The second line ("Fri, Dec 4, 08:00 UTC"). */
  date: string;
  /** What was put in ("$10"). */
  stake: string;
  /** What it becomes or became ("$33.56", "$0", "$12.00"). */
  figure: string;
  /** Whole LEAN minted by a lost position ("110"). */
  lean?: string;
  /** Make the stub a link to the full receipt. */
  href?: string;
  /** Or a button. */
  onClick?: () => void;
  className?: string;
}
/** A receipt in a list: two lines, the state at the right. Stack them with a space-2 gap. */
export declare function PositionStub(props: PositionStubProps): React.ReactElement;

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** primary: canary, on the desk, one per screen. quiet: outlined, on the desk. ink: on paper. @default "primary" */
  variant?: 'primary' | 'quiet' | 'ink';
  /** "md" is 48px high, "sm" 36px. @default "md" */
  size?: 'md' | 'sm';
  /** Fill the width of the container. @default false */
  block?: boolean;
  /** Make it a link. */
  href?: string;
  /** The label: a verb first, then the outcome ("Sign and put in $10"). */
  children: React.ReactNode;
}
/** The button. Primary canary on the desk, quiet on the desk, ink on paper. */
export declare function Button(props: ButtonProps): React.ReactElement;

export interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  /** The label above the input ("Amount"). */
  label: React.ReactNode;
  /** The unit before the figure. Pass null for none. @default "$" */
  prefix?: string | null;
  /** A muted line under the input. */
  hint?: React.ReactNode;
  /** A line that replaces the hint and marks the field. Say what the limit is and name the figure. */
  error?: React.ReactNode;
}
/** The amount input: label, prefix, a right-aligned figure, one line under it. Works on the desk and on a Slip. */
export declare function Field(props: FieldProps): React.ReactElement;

export interface LadderRow {
  /** As printed ("$62,000"). Also the value compared with `selected`. */
  strike: string;
  /** As printed ("27.5%"). */
  chance: string;
  /** As printed ("3.36x"). */
  pays: string;
  disabled?: boolean;
}
export interface LadderProps {
  rows: LadderRow[];
  /** The strike of the selected row. */
  selected?: string;
  onSelect?: (strike: string, row: LadderRow) => void;
  /** What the ladder is for ("BTC above, Fri, Dec 4"). Also its accessible name. */
  caption?: string;
  /** Column heads. @default ["Strike", "Chance", "Pays"] */
  heads?: [string, string, string];
  /** A SourceLine for the chance column. */
  source?: React.ReactNode;
  className?: string;
}
/** The strike ladder on the desk: strike, chance, pays. The selected row is the canary one. */
export declare function Ladder(props: LadderProps): React.ReactElement;

export interface PricePoint {
  /** Time of the close: ISO 8601 or ms since the epoch. */
  t: string | number;
  close: number;
}
export interface PriceChartProps {
  /** The closes, oldest first. */
  points: PricePoint[];
  /** The strike as a number, on the scale of the closes. */
  strike: number;
  /** The strike as printed ("$62,000"). */
  strikeLabel?: string;
  /** The settlement time. The zones run from the last close to it. */
  end?: string | number;
  /** Which side of the strike pays. @default "above" */
  side?: 'above' | 'below';
  /** Printed in the zone that pays ("Pays $33.56"). */
  paysLabel?: string;
  /** Printed in the other zone ("Lose $10"). */
  loseLabel?: string;
  /** Under the plot, left: the first close's time. */
  startLabel?: string;
  /** Under the plot, right: the settlement time. */
  endLabel?: string;
  /** The accessible name of the plot ("BTC hourly closes with the strike at $62,000"). */
  label: string;
  /** A SourceLine: the feed and the time of its last close. */
  source?: React.ReactNode;
  /** Height of the plot in px. @default 220 */
  height?: number;
  className?: string;
  style?: React.CSSProperties;
}
/** The price line, the dashed strike line and the two zones to settlement, each labelled in words. On the desk. */
export declare function PriceChart(props: PriceChartProps): React.ReactElement;

export interface SourceLineProps {
  /** The figure ("BTC $59,707"). Leave out when the line sits under the figure it sources. */
  value?: React.ReactNode;
  /** Where it came from ("Pyth"). */
  source: React.ReactNode;
  /** The source's own age or time ("12 s ago", "published 08:03:41 UTC"). */
  age?: React.ReactNode;
  /** The source is too old to act on. Say so in the age ("412 s old"). @default false */
  stale?: boolean;
  className?: string;
}
/** A figure, where it came from and how old it is. Every figure on screen has one. */
export declare function SourceLine(props: SourceLineProps): React.ReactElement;

export interface TopBarProps {
  /** Test USDC in the wallet, as printed ("$46.20"). The bar adds the words "test USDC". */
  money?: string;
  /** The positions link ("2 open"). */
  positions?: string;
  positionsHref?: string;
  onPositions?: () => void;
  /** The wallet address, already shortened ("AHL..cy"). Leave out when no wallet is connected: the bar then shows Connect. */
  wallet?: string;
  onWallet?: () => void;
  onConnect?: () => void;
  /** Where the wordmark links to. */
  href?: string;
  className?: string;
}
/** The bar at the top of the desk: wordmark, test money, positions, wallet. Two rows under 480px of its own width. */
export declare function TopBar(props: TopBarProps): React.ReactElement;

export interface LeanPaperAssets {
  /** Address of the provisional mark inside this system. */
  mark: string;
}

declare global {
  interface Window {
    LeanPaper: {
      BrandMark: typeof BrandMark;
      Slip: typeof Slip;
      Sentence: typeof Sentence;
      Receipt: typeof Receipt;
      Stamp: typeof Stamp;
      LineItems: typeof LineItems;
      PositionStub: typeof PositionStub;
      Button: typeof Button;
      Field: typeof Field;
      Ladder: typeof Ladder;
      PriceChart: typeof PriceChart;
      SourceLine: typeof SourceLine;
      TopBar: typeof TopBar;
      assets: LeanPaperAssets;
    };
  }
}
