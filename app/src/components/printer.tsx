// The receipt printer (printer.css, from app/sketches/skeuo-printer.html): a machine on the desk with the paper
// standing in its slot. Its glass shows one reading with its source and age and one state line, its light shows the
// state, its one key is the screen's button. Given a receipt it prints it: the slip in the slot leaves upward while
// the receipt feeds out in steps, the bar tears it, and the caller is told. It shows what it is given and decides
// nothing.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Link } from "../main.tsx";
import "../printer.css";

export type Light = "ready" | "busy" | "stopped" | "off";
/** The glass: a figure, where it came from, the source's own age, and the state line under it (null leaves the row empty). */
export type Display = { value: string; source: string; age: string; pending?: boolean; line: string | null };
/** The key: lit or not; held is lit, down and not pressable. With an href it is a link, lit or not, and always pressable. */
export type Keycap = { label: string; lit: boolean; held?: boolean; onClick?: () => void; href?: string };

// The feed is a thermal printer's: short, even advances. Then the tear, then a rest with the receipt out.
const STEPS = 14;
const FEED_MS = 1400;
const START_MS = 120;
const TEAR_MS = 280;
const NOTCH_MS = 220;
const REST_MS = 600;
// The slip ahead travels this much faster than the receipt, so the two read as two sheets with the desk between them
// even when the receipt is taller than the room above the slot (at the same speed their teeth would meet).
const LEAD = 1.15;
const EASE_OUT = "cubic-bezier(.23, 1, .32, 1)";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The upper edge paper leaves under: the nearest box above that cuts what runs out of it, else the screen's. */
function exitTop(el: HTMLElement): number {
  for (let up = el.parentElement; up !== null; up = up.parentElement) {
    if (getComputedStyle(up).overflowY !== "visible") return up.getBoundingClientRect().top;
  }
  return 0;
}

export function Printer(p: {
  /** The paper standing in the slot. */
  children: ReactNode;
  display: Display;
  light: Light;
  keycap: Keycap;
  /** A receipt to print (one slip). While it is set the paper cannot be used. */
  print?: ReactNode;
  /** Hold one frame of the print instead of running it: an advance of the feed (0 to 14) or the torn rest. For shots. */
  frame?: number | "rest";
  /** Called once the receipt is out, torn and at rest. Under reduced motion nothing moves and it is called at once. */
  onPrinted?: () => void;
}) {
  const rig = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const rcpt = useRef<HTMLDivElement>(null);
  const stub = useRef<HTMLDivElement>(null);
  const done = useRef(p.onPrinted);
  done.current = p.onPrinted;
  const printing = p.print !== undefined && p.print !== null;

  useEffect(() => {
    const [r, z, f, c, s] = [rig.current, zone.current, form.current, rcpt.current, stub.current];
    if (!printing || r === null || z === null || f === null || c === null || s === null) return;
    const px = (name: string) => parseFloat(getComputedStyle(r).getPropertyValue(name));
    const up = (y: number) => `translateY(${-y}px)`;
    // The receipt travels its own height and the tuck behind the bar; the slip ahead of it travels further (LEAD), and
    // far enough to be gone under the edge above.
    const measure = () => {
      const h = c.offsetHeight;
      const feed = h + px("--tuck");
      return { h, feed, away: Math.max(feed * LEAD, z.getBoundingClientRect().bottom - exitTop(z) + 12) };
    };

    if (p.frame !== undefined) {
      const pose = () => {
        const { h, feed, away } = measure();
        const step = p.frame === "rest" ? STEPS : p.frame!;
        c.style.transform = p.frame === "rest" ? up(px("--tuck") + px("--lift")) : up((feed * step) / STEPS - h);
        f.style.transform = up((away * step) / STEPS);
        s.style.transform = p.frame === "rest" ? "none" : "";
      };
      pose();
      // a frame is measured in type: set it again once the face has loaded, and when the window changes
      document.fonts.ready.then(pose);
      addEventListener("resize", pose);
      return () => {
        removeEventListener("resize", pose);
        c.style.transform = f.style.transform = s.style.transform = "";
      };
    }

    if (still()) {
      done.current?.();
      return;
    }
    const { h, feed, away } = measure();
    const stepped: KeyframeAnimationOptions = { delay: START_MS, duration: FEED_MS, easing: `steps(${STEPS}, end)`, fill: "both" };
    const runs = [c.animate([{ transform: up(-h) }, { transform: up(feed - h) }], stepped), f.animate([{ transform: up(0) }, { transform: up(away) }], stepped)];
    let rest = 0;
    // A confirmed position always reaches its page: if the feed never finishes (a hidden tab pauses it, a re-render
    // cancels it), this fires anyway, once, a little after the print would have ended.
    let fired = false;
    const finish = () => {
      if (fired) return;
      fired = true;
      done.current?.();
    };
    const backstop = window.setTimeout(finish, START_MS + FEED_MS + TEAR_MS + REST_MS + 1500);
    runs[0].finished.then(
      () => {
        // the tear: the receipt lifts off the bar and settles; a moment later the next slip's blank foot shows
        runs.push(
          c.animate([{ transform: up(px("--tuck")) }, { transform: up(px("--tuck") + px("--lift")) }], { duration: TEAR_MS, easing: EASE_OUT, fill: "forwards" }),
          s.animate([{ transform: up(-px("--stub")) }, { transform: up(0) }], { duration: NOTCH_MS, easing: "steps(1, end)", fill: "forwards" }),
        );
        rest = window.setTimeout(finish, TEAR_MS + REST_MS);
      },
      () => {},
    );
    return () => {
      clearTimeout(rest);
      clearTimeout(backstop);
      runs.forEach((a) => a.cancel());
    };
  }, [printing, p.frame]);

  const k = p.keycap;
  const cap = (
    <span className="lp-printer__cap">
      <span className="lp-printer__legend sentence-sm">{k.label}</span>
    </span>
  );
  return (
    <div className="lp-printer">
      <div className="lp-printer__rig" ref={rig} data-light={p.light}>
        <div className="lp-printer__zone" ref={zone}>
          <div className="lp-printer__form lp-slip" ref={form} inert={printing}>
            {p.children}
          </div>
          {printing && (
            <div className="lp-printer__spool" aria-hidden="true" inert>
              <div className="lp-printer__rcpt" ref={rcpt}>
                {p.print}
              </div>
              <div className="lp-printer__stub lp-slip" ref={stub} />
            </div>
          )}
        </div>
        <div className="lp-printer__machine">
          <div className="lp-printer__ground" />
          <div className="lp-printer__body">
            <div className="lp-printer__top">
              <div className="lp-printer__slot" />
              <div className="lp-printer__cast" />
            </div>
            <div className="lp-printer__front">
              <div className="lp-printer__plate" aria-hidden="true">
                <span className="lp-printer__mark label">lean paper</span>
                <span className="lp-printer__led" />
              </div>
              <div className="lp-printer__well">
                <div className="lp-printer__glass">
                  <p className={`lp-printer__read${p.display.pending ? " ph" : ""}`}>
                    <span className="sentence-sm">{p.display.value}</span>
                    <span className="lp-printer__source text-sm">
                      {p.display.source}, {p.display.age}
                    </span>
                  </p>
                  <p className="lp-printer__status text-sm" role="status">
                    {p.display.line}
                  </p>
                </div>
              </div>
              {k.href !== undefined ? (
                <Link href={k.href} className={k.lit ? "lp-printer__key" : "lp-printer__key is-unlit"}>
                  {cap}
                </Link>
              ) : (
                <button type="button" className="lp-printer__key" disabled={!k.lit || k.held} data-held={k.held ? "" : undefined} onClick={k.onClick}>
                  {cap}
                </button>
              )}
            </div>
          </div>
          <div className="lp-printer__bar" />
        </div>
      </div>
    </div>
  );
}
