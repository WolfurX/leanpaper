/* @ds-bundle: {"format":4,"namespace":"LeanPaper","components":[{"name":"BrandMark"},{"name":"Slip"},{"name":"Sentence"},{"name":"Receipt"},{"name":"Stamp"},{"name":"LineItems"},{"name":"PositionStub"},{"name":"Button"},{"name":"Field"},{"name":"Ladder"},{"name":"PriceChart"},{"name":"SourceLine"},{"name":"TopBar"}]} */
(function () {
  "use strict";

  // Uploaded files of this artifact. A blob address resolves only inside the system it was
  // uploaded to; outside it, pass your own copy of assets/Logo/mark.svg as BrandMark's src.
  var ASSETS = {
    mark: "/_blob/dfe4d226e303a38e4d1649d4d02e861e"
  };

  var React = window.React;
  var h = React.createElement;
  var uid = 0;

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(" ");
  }
  // Copy of props without the named keys: what is left goes on the root element.
  function rest(props, keys) {
    var out = {};
    for (var k in props) if (Object.prototype.hasOwnProperty.call(props, k) && keys.indexOf(k) < 0) out[k] = props[k];
    return out;
  }
  function merge(a, b) {
    var out = {};
    var k;
    for (k in a) out[k] = a[k];
    for (k in b || {}) out[k] = b[k];
    return out;
  }
  function useUid(prefix) {
    return React.useMemo(function () { uid += 1; return prefix + uid; }, [prefix]);
  }

  /* ---- BrandMark: the provisional mark and the live wordmark ---- */
  function BrandMark(props) {
    var size = props.size == null ? 32 : props.size;
    var word = props.wordmark !== false;
    var mark = props.mark !== false;
    var p = rest(props, ["size", "wordmark", "mark", "src", "href", "className", "style"]);
    p.className = cx("lp-brand", props.className);
    p.style = merge({ "--lp-h": size + "px" }, props.style);
    var kids = [
      mark ? h("img", { key: "m", className: "lp-brand__mark", src: props.src || ASSETS.mark, alt: word ? "" : "lean paper", width: size, height: size }) : null,
      word ? h("span", { key: "w", className: "lp-brand__word display" }, "lean paper") : null
    ];
    if (props.href) {
      p.href = props.href;
      return h("a", p, kids);
    }
    return h("span", p, kids);
  }

  /* ---- Slip: the paper surface ---- */
  function Slip(props) {
    var p = rest(props, ["as", "className", "children"]);
    p.className = cx("lp-slip", props.className);
    return h(props.as || "div", p, props.children);
  }

  /* ---- Sentence: the form before signing ---- */
  function blank(value, label, onClick) {
    return h("button", { type: "button", className: "lp-blank", "aria-label": label + " " + value, onClick: onClick }, value);
  }
  function Sentence(props) {
    var p = rest(props, ["asset", "side", "strike", "date", "amount", "gets", "pending", "onSide", "onStrike", "onDate", "onAmount", "className"]);
    p.className = cx("lp-sentence sentence", props.pending && "lp-sentence--pending", props.className);
    return h("p", p,
      "I think ", props.asset || "BTC", " will be ",
      blank(props.side, "Side", props.onSide), " ",
      blank(props.strike, "Strike", props.onStrike), " on ",
      blank(props.date, "Date", props.onDate), ". If I put ",
      blank(props.amount, "Amount", props.onAmount), " I\u00a0get ",
      h("span", { className: "lp-mark" }, props.gets), ".");
  }

  /* ---- LineItems: label left, value right ---- */
  function LineItems(props) {
    var p = rest(props, ["items", "className"]);
    p.className = cx("lp-items text", props.className);
    return h("dl", p, (props.items || []).map(function (it, i) {
      return h("div", { key: i, className: "lp-items__row" },
        h("dt", { className: "lp-items__label" }, it.label),
        h("dd", { className: "lp-items__value" },
          it.value,
          it.note ? h("span", { className: "lp-items__note text-sm" }, it.note) : null));
    }));
  }

  /* ---- Stamp: Paid, Lost, Void ---- */
  var STAMP_WORDS = { paid: "PAID", lost: "LOST", "void": "VOID" };
  function Stamp(props) {
    var kind = props.kind || "paid";
    var p = rest(props, ["kind", "size", "className", "children"]);
    p.className = cx("lp-stamp", "lp-stamp--" + kind, props.size === "sm" && "lp-stamp--sm", props.className);
    return h("span", p, props.children || STAMP_WORDS[kind]);
  }

  /* ---- Receipt: the slip after signing ---- */
  var STATE_STAMP = { won: "paid", lost: "lost", "void": "void" };
  function Receipt(props) {
    var state = props.state || "open";
    var p = rest(props, ["state", "asset", "side", "strike", "date", "stake", "figure", "opened", "items", "lean", "leanNote", "signature", "signatureLabel", "feed", "className", "children"]);
    p.className = cx("lp-receipt lp-slip", "lp-receipt--" + state, props.className);
    var figure;
    if (state === "won") figure = h("p", { className: "lp-receipt__figure lp-receipt__figure--won display" }, "Won ", props.figure);
    else if (state === "lost") figure = h("p", { className: "lp-receipt__figure lp-receipt__figure--lost display" }, "Lost ", props.stake);
    else if (state === "void") figure = h("p", { className: "lp-receipt__figure display" }, "Refunded ", props.stake);
    else figure = h("p", { className: "lp-receipt__figure display" }, h("span", { className: "lp-mark" }, props.figure), h("span", { className: "lp-receipt__if sentence" }, "if right"));
    var body = h("article", p,
      h("header", { className: "lp-receipt__head" },
        h("div", { className: "lp-receipt__id" },
          h("span", { className: "lp-receipt__brand sentence-sm" }, "lean paper"),
          props.opened ? h("span", { className: "lp-receipt__opened label" }, props.opened) : null),
        state === "open"
          ? h("span", { className: "lp-receipt__open label" }, "Open")
          : h(Stamp, { kind: STATE_STAMP[state] })),
      h("p", { className: "lp-receipt__sentence sentence" },
        "I think ", props.asset || "BTC", " will be ", props.side, " ", props.strike, " on ", props.date, ". I\u00a0put ", props.stake, "."),
      figure,
      props.items && props.items.length ? h("hr", { className: "lp-receipt__rule" }) : null,
      props.items && props.items.length ? h(LineItems, { items: props.items }) : null,
      props.lean ? h("hr", { className: "lp-receipt__rule" }) : null,
      props.lean ? h("div", { className: "lp-receipt__lean" },
        h("span", { className: "lp-receipt__lean-label text" }, "LEAN minted"),
        h("span", { className: "lp-receipt__lean-value display-sm" }, "+", props.lean),
        props.leanNote ? h("p", { className: "lp-receipt__lean-note text-sm" }, props.leanNote) : null) : null,
      props.children,
      props.signature ? h("hr", { className: "lp-receipt__rule" }) : null,
      props.signature ? h("footer", { className: "lp-receipt__sig" },
        h("span", { className: "label" }, props.signatureLabel || "Signature"),
        h("span", { className: "lp-receipt__sig-value text-sm" }, props.signature)) : null);
    return props.feed ? h("div", { className: "lp-feed" }, body) : body;
  }

  /* ---- PositionStub: a receipt in a list ---- */
  function PositionStub(props) {
    var state = props.state || "open";
    var p = rest(props, ["state", "asset", "side", "strike", "date", "stake", "figure", "lean", "href", "className"]);
    p.className = cx("lp-stub lp-slip", "lp-stub--" + state, props.className);
    var kids = [
      h("span", { key: "1", className: "lp-stub__row" },
        h("span", { className: "lp-stub__what sentence-sm" }, props.asset || "BTC", " ", props.side, " ", props.strike),
        h("span", { className: "lp-stub__amount sentence-sm" }, props.stake, " \u2192 ", props.figure)),
      h("span", { key: "2", className: "lp-stub__row" },
        h("span", { className: "lp-stub__sub text-sm" }, props.date,
          props.lean ? h("span", { className: "lp-stub__lean" }, " +", props.lean, " LEAN") : null),
        state === "open"
          ? h("span", { className: "lp-stub__state lp-stub__open label" }, "Open")
          : h(Stamp, { kind: STATE_STAMP[state], size: "sm", className: "lp-stub__state" }))
    ];

    if (props.href) {
      p.href = props.href;
      return h("a", p, kids);
    }
    if (props.onClick) {
      p.type = "button";
      return h("button", p, kids);
    }
    return h("div", p, kids);
  }

  /* ---- Button ---- */
  function Button(props) {
    var variant = props.variant || "primary";
    var p = rest(props, ["variant", "size", "block", "href", "className", "children"]);
    p.className = cx("lp-btn sentence-sm", "lp-btn--" + variant, props.size === "sm" && "lp-btn--sm", props.block && "lp-btn--block", props.className);
    if (props.href) {
      p.href = props.href;
      if (props.disabled) {
        delete p.href;
        delete p.disabled;
        p["aria-disabled"] = "true";
      }
      return h("a", p, props.children);
    }
    p.type = props.type || "button";
    return h("button", p, props.children);
  }

  /* ---- Field: the amount input ---- */
  function Field(props) {
    var auto = useUid("lp-field-");
    var id = props.id || auto;
    var p = rest(props, ["label", "prefix", "hint", "error", "id", "className", "style"]);
    p.id = id;
    p.className = "lp-field__input";
    p.type = props.type || "text";
    p.inputMode = props.inputMode || "decimal";
    p.autoComplete = props.autoComplete || "off";
    if (props.hint || props.error) p["aria-describedby"] = id + "-hint";
    if (props.error) p["aria-invalid"] = "true";
    return h("div", { className: cx("lp-field", props.error && "lp-field--error", props.className), style: props.style },
      h("label", { className: "lp-field__label label", htmlFor: id }, props.label),
      h("div", { className: "lp-field__box" },
        props.prefix === null ? null : h("span", { className: "lp-field__prefix", "aria-hidden": "true" }, props.prefix || "$"),
        h("input", p)),
      props.error || props.hint ? h("p", { id: id + "-hint", className: "lp-field__hint text-sm" }, props.error || props.hint) : null);
  }

  /* ---- Ladder: strike, chance, pays ---- */
  function Ladder(props) {
    var heads = props.heads || ["Strike", "Chance", "Pays"];
    var p = rest(props, ["rows", "selected", "onSelect", "caption", "heads", "source", "className"]);
    p.className = cx("lp-ladder", props.className);
    p.role = "radiogroup";
    p["aria-label"] = props.caption || heads[0];
    return h("div", p,
      props.caption ? h("p", { className: "lp-ladder__caption label" }, props.caption) : null,
      h("div", { className: "lp-ladder__head label", "aria-hidden": "true" },
        h("span", null, heads[0]), h("span", null, heads[1]), h("span", null, heads[2])),
      (props.rows || []).map(function (r, i) {
        var on = r.strike === props.selected;
        return h("button", {
          key: i, type: "button", role: "radio", "aria-checked": on ? "true" : "false", disabled: r.disabled,
          className: "lp-ladder__row text",
          onClick: props.onSelect ? function () { props.onSelect(r.strike, r); } : undefined
        }, h("span", null, r.strike), h("span", null, r.chance), h("span", null, r.pays));
      }),
      props.source ? h("div", { className: "lp-ladder__source" }, props.source) : null);
  }

  /* ---- PriceChart: the price line, the strike line, the pays and lose zones ---- */
  function ms(t) {
    return typeof t === "number" ? t : Date.parse(t);
  }
  function PriceChart(props) {
    var id = useUid("lp-chart-");
    var pts = props.points || [];
    var p = rest(props, ["points", "strike", "strikeLabel", "end", "side", "paysLabel", "loseLabel", "startLabel", "endLabel", "label", "source", "height", "className", "style"]);
    p.className = cx("lp-chart", props.className);
    p.style = merge(props.height == null ? {} : { "--lp-chart-h": props.height + "px" }, props.style);
    var plot = null;
    if (pts.length > 1 && props.strike != null) {
      var k = props.strike;
      var t0 = ms(pts[0].t);
      var tLast = ms(pts[pts.length - 1].t);
      var tEnd = props.end == null ? tLast : Math.max(tLast, ms(props.end));
      var lo0 = k;
      var hi0 = k;
      pts.forEach(function (q) { lo0 = Math.min(lo0, q.close); hi0 = Math.max(hi0, q.close); });
      var pad = (hi0 - lo0) * 0.18 || 1;
      var lo = lo0 - pad;
      var hi = hi0 + pad;
      var x = function (t) { return ((t - t0) / (tEnd - t0)) * 100; };
      var y = function (v) { return (1 - (v - lo) / (hi - lo)) * 100; };
      var d = pts.map(function (q, i) { return (i === 0 ? "M" : "L") + x(ms(q.t)).toFixed(2) + " " + y(q.close).toFixed(2); }).join(" ");
      var yk = y(k);
      var zx = x(tLast);
      var above = props.side !== "below";
      var upLabel = above ? props.paysLabel : props.loseLabel;
      var downLabel = above ? props.loseLabel : props.paysLabel;
      var paysFill = "url(#" + id + "-pays)";
      var loseFill = "url(#" + id + "-lose)";
      plot = h("div", { className: "lp-chart__plot", role: "img", "aria-label": props.label },
        zx < 100 ? h("svg", { className: "lp-chart__layer", "aria-hidden": "true" },
          h("defs", null,
            h("pattern", { id: id + "-pays", width: 8, height: 8, patternUnits: "userSpaceOnUse" },
              h("path", { className: "lp-chart__hatch", d: "M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6" })),
            h("pattern", { id: id + "-lose", width: 8, height: 8, patternUnits: "userSpaceOnUse" },
              h("rect", { className: "lp-chart__dot", x: 3, y: 3, width: 2, height: 2 }))),
          h("rect", { x: zx + "%", y: 0, width: (100 - zx) + "%", height: yk + "%", fill: above ? paysFill : loseFill }),
          h("rect", { x: zx + "%", y: yk + "%", width: (100 - zx) + "%", height: (100 - yk) + "%", fill: above ? loseFill : paysFill })) : null,
        zx < 100 ? h("div", { className: "lp-chart__now", style: { left: zx + "%" } }) : null,
        h("svg", { className: "lp-chart__layer", viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" },
          h("path", { className: "lp-chart__line", d: d, vectorEffect: "non-scaling-stroke" })),
        h("div", { className: "lp-chart__last", style: { left: zx + "%", top: y(pts[pts.length - 1].close) + "%" } }),
        h("div", { className: "lp-chart__strike", style: { top: yk + "%" } }),
        props.strikeLabel ? h("span", { className: "lp-chart__tag lp-chart__tag--strike label", style: { left: 0, bottom: "calc(" + (100 - yk) + "% + 5px)" } }, props.strikeLabel) : null,
        zx < 100 && upLabel ? h("span", { className: cx("lp-chart__tag label", above ? "lp-chart__tag--pays" : "lp-chart__tag--lose"), style: { right: 8, bottom: "calc(" + (100 - yk) + "% + 5px)" } }, upLabel) : null,
        zx < 100 && downLabel ? h("span", { className: cx("lp-chart__tag label", above ? "lp-chart__tag--lose" : "lp-chart__tag--pays"), style: { right: 8, top: "calc(" + yk + "% + 6px)" } }, downLabel) : null);
    } else {
      plot = h("div", { className: "lp-chart__plot", "aria-hidden": "true" });
    }
    return h("figure", p,
      plot,
      props.startLabel || props.endLabel ? h("div", { className: "lp-chart__axis label", "aria-hidden": "true" },
        h("span", null, props.startLabel), h("span", null, props.endLabel)) : null,
      props.source ? h("figcaption", null, props.source) : null);
  }

  /* ---- SourceLine: a figure, where it came from, how old it is ---- */
  function SourceLine(props) {
    var p = rest(props, ["value", "source", "age", "stale", "className"]);
    p.className = cx("lp-source text-sm", props.stale && "lp-source--stale", props.className);
    return h("p", p,
      props.value ? h("span", { className: "lp-source__value" }, props.value) : null,
      h("span", { className: "lp-source__from" }, props.source, props.age ? ", " : "",
        props.age ? h("span", { className: "lp-source__age" }, props.age) : null));
  }

  /* ---- TopBar: wordmark, test money, positions, wallet ---- */
  function TopBar(props) {
    var p = rest(props, ["money", "positions", "positionsHref", "onPositions", "wallet", "onWallet", "onConnect", "href", "className"]);
    p.className = cx("lp-topbar", props.className);
    var positions = null;
    if (props.positions != null) {
      positions = props.positionsHref
        ? h("a", { className: "lp-topbar__positions text", href: props.positionsHref }, props.positions)
        : h("button", { type: "button", className: "lp-topbar__positions text", onClick: props.onPositions }, props.positions);
    }
    return h("header", p,
      h("div", { className: "lp-topbar__in" },
        h(BrandMark, { className: "lp-topbar__brand", size: 24, href: props.href }),
        props.money != null ? h("span", { className: "lp-topbar__money text" }, props.money, " ",
          h("span", { className: "lp-topbar__unit" }, "test", h("span", { className: "lp-topbar__wide" }, " USDC"))) : null,
        positions,
        props.wallet
          ? h(Button, { className: "lp-topbar__wallet", variant: "quiet", size: "sm", onClick: props.onWallet, "aria-label": "Wallet " + props.wallet }, props.wallet)
          : h(Button, { className: "lp-topbar__wallet", variant: "quiet", size: "sm", onClick: props.onConnect }, "Connect")));
  }

  var api = {
    BrandMark: BrandMark,
    Slip: Slip,
    Sentence: Sentence,
    Receipt: Receipt,
    Stamp: Stamp,
    LineItems: LineItems,
    PositionStub: PositionStub,
    Button: Button,
    Field: Field,
    Ladder: Ladder,
    PriceChart: PriceChart,
    SourceLine: SourceLine,
    TopBar: TopBar,
    assets: ASSETS
  };
  window.LeanPaper = Object.assign(window.LeanPaper || {}, api);
})();
