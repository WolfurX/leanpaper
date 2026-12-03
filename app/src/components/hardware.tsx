// The factory's parts (hardware.css): the graphite body with its top face and its shade on the desk, the glass, the
// key, the light and the plate. Every drawn object on the desk is assembled from these, so all of them are made of the
// same materials under the same lamp. They show what they are given and decide nothing.
import type { ReactNode } from "react";
import { Link } from "../main.tsx";
import "../hardware.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * A body standing on the desk: its shade and the lamp's pool on the desk, the shell, the top face (`top` is laid in
 * it: a slot, a spike's foot) and the front, which holds the parts. `after` is drawn over the body (the tear bar).
 */
export function Body(p: { className?: string; top?: ReactNode; after?: ReactNode; children: ReactNode }) {
  return (
    <div className={cx("hw-machine", p.className)}>
      <div className="hw-ground" />
      <div className="hw-body">
        <div className="hw-top">{p.top}</div>
        <div className="hw-front">{p.children}</div>
      </div>
      {p.after}
    </div>
  );
}

export type Light = "ready" | "busy" | "stopped" | "off";

/** The mark pressed into the body, and a light beside it when the object has one. */
export function Nameplate({ mark, light }: { mark: string; light?: Light }) {
  return (
    <div className="hw-nameplate" aria-hidden="true">
      <span className="hw-mark label">{mark}</span>
      {light !== undefined && <span className="hw-led" data-light={light} />}
    </div>
  );
}

/** A well with glass in it; what is behind the glass is lit. `over` lays the glass's edge over a lit part (a level). */
export function Glass(p: { className?: string; wellClassName?: string; over?: boolean; ariaHidden?: boolean; children: ReactNode }) {
  return (
    <div className={cx("hw-well", p.wellClassName)} aria-hidden={p.ariaHidden || undefined}>
      <div className={cx("hw-glass", p.over && "hw-glass--over", p.className)}>{p.children}</div>
    </div>
  );
}

/**
 * A key: a cap in a well. Lit is the canary cap with a lamp behind it, for the one thing the screen is for; plain is
 * the body's plastic, for the keys beside it. A key that is not lit (or is disabled) does not travel; held is down
 * and not pressable. With an href it is a link, lit or not, and always pressable. `down` makes it a latching key of a
 * row: the chosen one stays down (a button says so with aria-pressed, a link with aria-current) and can still be
 * pressed.
 */
export type KeyProps = {
  label: ReactNode;
  lit: boolean;
  plain?: boolean;
  small?: boolean;
  held?: boolean;
  down?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  href?: string;
  className?: string;
  ariaLabel?: string;
};

export function Key(k: KeyProps) {
  const cap = (
    <span className="hw-cap">
      <span className="hw-legend sentence-sm">{k.label}</span>
    </span>
  );
  const base = cx("hw-key", k.plain && "hw-key--plain", k.small && "hw-key--sm", k.down && "is-down", k.className);
  // held and not lit: down in its well with the lamp off (the printer's key while a receipt prints)
  const heldOff = k.held && !k.lit && !k.plain ? "is-unlit" : null;
  if (k.href !== undefined) {
    return (
      <Link href={k.href} className={cx(base, !k.lit && !k.plain && "is-unlit")} ariaLabel={k.ariaLabel} ariaCurrent={k.down ? "page" : undefined} onClick={k.onClick}>
        {cap}
      </Link>
    );
  }
  const off = k.plain ? k.disabled === true : !k.lit;
  return (
    <button
      type="button"
      className={cx(base, heldOff)}
      disabled={off || k.held}
      data-held={k.held ? "" : undefined}
      aria-pressed={k.down === undefined ? undefined : k.down}
      onClick={k.onClick}
      aria-label={k.ariaLabel}
    >
      {cap}
    </button>
  );
}

/**
 * A display standing on the desk: a body whose front is a bezel round one glass, for a chart. `controls` sit in the
 * bezel above the glass, `foot` is engraved in the bezel under it.
 */
export function Monitor(p: { className?: string; glassClassName?: string; controls?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  return (
    <Body className={cx("hw-monitor", p.className)}>
      {p.controls !== undefined && <div className="hw-monitor__controls">{p.controls}</div>}
      <Glass className={cx("hw-monitor__glass", p.glassClassName)}>{p.children}</Glass>
      {p.foot !== undefined && <div className="hw-monitor__foot">{p.foot}</div>}
    </Body>
  );
}

/** A small body that holds one key and the mark, standing on the desk; `also` sets a plain key under it. */
export function Plate(p: { className?: string; mark?: string; keycap: KeyProps; also?: KeyProps }) {
  return (
    <div className={cx("hw-plate", p.className)}>
      <Body>
        <Nameplate mark={p.mark ?? "lean paper"} />
        <Key {...p.keycap} />
        {p.also !== undefined && <Key {...p.also} plain />}
      </Body>
    </div>
  );
}

/** The holder that lets an object's pool reach the screen's edge in a padded column. */
export function Stage({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("hw-stage", className)}>{children}</div>;
}
