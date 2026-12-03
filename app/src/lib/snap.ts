// "Save receipt": the receipt as the page draws it, painted onto a canvas at 2x on the desk colour with a margin, and
// handed to the share sheet or saved. No library: the receipt's own layout is read from the page (each text run where
// the browser set it, in the face and colour it was set in; the paper's serrated edge from the slip's tokens; rules,
// marks and the stamp from their boxes) and painted again, so the image is the receipt on screen and nothing else.
// Keys and buttons on it are left out. Under it, in small type, "test money on Solana devnet".

const SCALE = 2;
const MARGIN = 32;
const NOTE = "test money on Solana devnet";

type Box = { x: number; y: number; w: number; h: number };

const px = (v: string): number => parseFloat(v) || 0;
const visible = (c: string): boolean => c !== "" && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c);

/** The font-stretch keyword nearest a wdth axis value; the run is then fitted to the width the page gave it. */
function stretch(fvs: string): CanvasFontStretch {
  const m = fvs.match(/"wdth"\s+([\d.]+)/);
  const w = m === null ? 100 : Number(m[1]);
  if (w <= 80) return "condensed";
  if (w <= 93) return "semi-condensed";
  return "normal";
}

function setFont(ctx: CanvasRenderingContext2D, s: CSSStyleDeclaration): void {
  const kw = stretch(s.fontVariationSettings);
  // the keyword rides the shorthand too, for a browser without ctx.fontStretch
  ctx.font = `${s.fontWeight} ${kw} ${s.fontSize} ${s.fontFamily}`;
  if ("fontStretch" in ctx) ctx.fontStretch = kw;
  if ("letterSpacing" in ctx) ctx.letterSpacing = s.letterSpacing === "normal" ? "0px" : s.letterSpacing;
}

/** The paper: the slip's body with the teeth of its mask (lp-slip in styles.css): apexes out, one in the middle. */
function paper(ctx: CanvasRenderingContext2D, b: Box, tooth: number, depth: number, fill: string): void {
  const half = tooth / 2;
  const apex = b.x + b.w / 2;
  const off = (x: number) => {
    const u = (((x - apex) % tooth) + tooth) % tooth;
    return (Math.min(u, tooth - u) * depth) / half;
  };
  const xs = [b.x, b.x + b.w];
  for (let x = apex - Math.ceil(b.w / tooth) * tooth; x < b.x + b.w; x += half) if (x > b.x) xs.push(x);
  xs.sort((p, q) => p - q);
  ctx.beginPath();
  xs.forEach((x, i) => (i === 0 ? ctx.moveTo(x, b.y + off(x)) : ctx.lineTo(x, b.y + off(x))));
  for (const x of [...xs].reverse()) ctx.lineTo(x, b.y + b.h - off(x));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function borders(ctx: CanvasRenderingContext2D, el: Element, s: CSSStyleDeclaration, r: DOMRect): void {
  const sides = [
    ["Top", r.left, r.top, r.right, r.top],
    ["Bottom", r.left, r.bottom, r.right, r.bottom],
    ["Left", r.left, r.top, r.left, r.bottom],
    ["Right", r.right, r.top, r.right, r.bottom],
  ] as const;
  for (const [side, x1, y1, x2, y2] of sides) {
    const w = px(s.getPropertyValue(`border-${side.toLowerCase()}-width`));
    const style = s.getPropertyValue(`border-${side.toLowerCase()}-style`);
    if (w === 0 || style === "none" || style === "hidden") continue;
    ctx.save();
    ctx.strokeStyle = s.getPropertyValue(`border-${side.toLowerCase()}-color`);
    ctx.lineWidth = w;
    if (style === "dashed") ctx.setLineDash([w * 3, w * 3]);
    const inset = side === "Top" || side === "Left" ? w / 2 : -w / 2;
    const horiz = side === "Top" || side === "Bottom";
    ctx.beginPath();
    ctx.moveTo(horiz ? x1 : x1 + inset, horiz ? y1 + inset : y1);
    ctx.lineTo(horiz ? x2 : x2 + inset, horiz ? y2 + inset : y2);
    ctx.stroke();
    ctx.restore();
  }
  void el;
}

/** The stamp: a turned box with a double rule and its word, drawn about its centre. */
function stamp(ctx: CanvasRenderingContext2D, el: HTMLElement, s: CSSStyleDeclaration): void {
  const r = el.getBoundingClientRect();
  const m = new DOMMatrix(s.transform);
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const bw = px(s.borderTopWidth);
  ctx.save();
  ctx.translate(r.left + r.width / 2, r.top + r.height / 2);
  ctx.rotate(Math.atan2(m.b, m.a));
  ctx.strokeStyle = s.color;
  const line = Math.max(1, Math.round(bw / 3));
  ctx.lineWidth = line;
  ctx.strokeRect(-w / 2 + line / 2, -h / 2 + line / 2, w - line, h - line);
  if (s.borderTopStyle === "double") ctx.strokeRect(-w / 2 + bw - line / 2, -h / 2 + bw - line / 2, w - 2 * bw + line, h - 2 * bw + line);
  setFont(ctx, s);
  ctx.fillStyle = s.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const word = el.textContent ?? "";
  // letter spacing also trails the last letter; the box centres the word with it
  const ls = px(s.letterSpacing);
  ctx.fillText(word, ls / 2, (px(s.paddingTop) - px(s.paddingBottom)) / 2 + 1);
  ctx.restore();
}

const skip = (el: Element | null, root: Element): boolean => {
  for (let e = el; e !== null && e !== root; e = e.parentElement) {
    if (e.tagName === "BUTTON") return true;
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden") return true;
  }
  return false;
};
const turned = (el: Element | null, root: Element): HTMLElement | null => {
  for (let e = el; e !== null && e !== root; e = e.parentElement) if (getComputedStyle(e).transform !== "none") return e as HTMLElement;
  return null;
};

/** Every word of the receipt where the page set it, fitted to its width there. */
function text(ctx: CanvasRenderingContext2D, root: HTMLElement): void {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    const node = n as Text;
    const parent = node.parentElement;
    if (parent === null || skip(parent, root) || turned(parent, root) !== null) continue;
    const s = getComputedStyle(parent);
    const str = node.data;
    // characters with their boxes, cut into runs at spaces and at line breaks
    type Run = { s: string; l: number; r: number; t: number; h: number };
    let run: Run | null = null;
    const runs: Run[] = [];
    for (let i = 0; i < str.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const b = range.getClientRects()[0];
      const ch = str[i];
      if (b === undefined || /\s/.test(ch)) {
        if (run !== null) runs.push(run);
        run = null;
        continue;
      }
      if (run !== null && Math.abs(b.top - run.t) < 1) {
        run.s += ch;
        run.r = b.right;
      } else {
        if (run !== null) runs.push(run);
        run = { s: ch, l: b.left, r: b.right, t: b.top, h: b.height };
      }
    }
    if (run !== null) runs.push(run);
    if (runs.length === 0) continue;
    setFont(ctx, s);
    ctx.fillStyle = s.color;
    ctx.textBaseline = "alphabetic";
    // a decoration reaches the text of every in-flow box inside the one that sets it (flex items included), never past
    // an atomic inline (inline-block, inline-flex) that does not set its own
    let deco: CSSStyleDeclaration | null = null;
    for (let e: Element | null = parent; e !== null && deco === null; e = e === root ? null : e.parentElement) {
      const es = getComputedStyle(e);
      if (es.textDecorationLine.includes("underline")) deco = es;
      else if (es.display.startsWith("inline-")) break;
    }
    for (const r of runs) {
      const m = ctx.measureText(r.s);
      const asc = m.fontBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent;
      const base = r.t + (r.h - (asc + desc)) / 2 + asc;
      const k = m.width > 0 ? (r.r - r.l) / m.width : 1;
      ctx.save();
      ctx.translate(r.l, base);
      ctx.scale(k, 1);
      ctx.fillText(r.s, 0, 0);
      ctx.restore();
      if (deco !== null) {
        const off = deco.textUnderlineOffset === "auto" ? 2 : px(deco.textUnderlineOffset) || 2;
        ctx.fillStyle = deco.textDecorationColor;
        ctx.fillRect(r.l, base + off, r.r - r.l, Math.max(1, px(deco.textDecorationThickness) || 1));
        ctx.fillStyle = s.color;
      }
    }
  }
}

/** A PNG of the receipt element as it is drawn now. */
export async function receiptPng(el: HTMLElement): Promise<Blob> {
  await document.fonts.ready;
  const r = el.getBoundingClientRect();
  const desk = getComputedStyle(document.documentElement);
  const noteSize = 12;
  const W = Math.ceil(r.width + 2 * MARGIN);
  const H = Math.ceil(r.height + 2 * MARGIN + noteSize + 8);
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = desk.backgroundColor;
  ctx.fillRect(0, 0, W, H);
  ctx.translate(MARGIN - r.left, MARGIN - r.top);

  const rs = getComputedStyle(el);
  paper(ctx, { x: r.left, y: r.top, w: r.width, h: r.height }, px(rs.getPropertyValue("--tooth")), px(rs.getPropertyValue("--tooth")) / 2, rs.backgroundColor);
  for (const e of el.querySelectorAll("*")) {
    if (skip(e, el)) continue;
    const s = getComputedStyle(e);
    const t = turned(e, el);
    if (t === e && e.classList.contains("lp-stamp")) {
      stamp(ctx, e as HTMLElement, s);
      continue;
    }
    if (t !== null) continue;
    if (visible(s.backgroundColor)) {
      ctx.fillStyle = s.backgroundColor;
      for (const b of e.getClientRects()) ctx.fillRect(b.left, b.top, b.width, b.height);
    }
    borders(ctx, e, s, e.getBoundingClientRect());
  }
  text(ctx, el);

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.font = `400 semi-condensed ${noteSize}px ${desk.fontFamily}`;
  if ("fontStretch" in ctx) ctx.fontStretch = "semi-condensed";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--desk-muted").trim() || "#9A9DA6";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(NOTE, MARGIN, H - MARGIN / 2 - 2);
  return new Promise((done, fail) => canvas.toBlob((b) => (b === null ? fail(new Error("toBlob")) : done(b)), "image/png"));
}

/** The share sheet with the file where the browser can share files, else a download. "cancelled" is the user's no. */
export async function shareOrSave(blob: Blob, name: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "lean paper receipt" });
      return "shared";
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return "cancelled";
      // NotAllowedError (the gesture ran out) and the rest fall through to a download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "saved";
}
