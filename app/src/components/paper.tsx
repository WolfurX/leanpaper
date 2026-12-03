// The small parts of the design system (design-system/project/components) the screens share: the button classes,
// label and value rows, the stamp of a settled position and the source line. They print what they are given.
import type { ReactNode } from "react";

/** Class of a system button: primary (canary, on the desk), quiet (on the desk) or ink (printed on paper). */
export const btn = (variant: "primary" | "quiet" | "ink" = "primary", block = variant === "primary"): string =>
  `btn lp-btn lp-btn--${variant}${block ? " lp-btn--block" : ""} sentence-sm`;

export type Item = { label: ReactNode; value: ReactNode; note?: ReactNode };

/** Label left, value right, an optional smaller line under the value. Null entries are skipped. */
export function Items({ items, className }: { items: (Item | null)[]; className?: string }) {
  return (
    <dl className={`lp-items text${className === undefined ? "" : ` ${className}`}`}>
      {items.map((it, i) =>
        it === null ? null : (
          <div key={i} className="lp-items__row">
            <dt className="lp-items__label">{it.label}</dt>
            <dd className="lp-items__value">
              {it.value}
              {it.note !== undefined && <span className="lp-items__note text-sm">{it.note}</span>}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

// The stamp word is the one place capitals are typed.
const STAMP = { paid: "PAID", lost: "LOST", void: "REFUNDED" };
export type StampKind = keyof typeof STAMP;

export function Stamp({ kind, small }: { kind: StampKind; small?: boolean }) {
  return <span className={`lp-stamp lp-stamp--${kind}${small ? " lp-stamp--sm lp-stub__state" : ""}`}>{STAMP[kind]}</span>;
}

/** A figure, where it came from and the source's own age. */
export function SourceLine({ value, source, age, className }: { value?: string; source: string; age?: string; className?: string }) {
  return (
    <p className={`lp-source text-sm${className === undefined ? "" : ` ${className}`}`}>
      {value !== undefined && <span className="lp-source__value">{value}</span>}
      <span>
        {source}
        {age !== undefined && (
          <>
            , <span className="lp-source__age">{age}</span>
          </>
        )}
      </span>
    </p>
  );
}
