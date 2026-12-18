import { test } from "node:test";
import assert from "node:assert/strict";
import { age, atBoth, atBothSec, clockUtc, countdown, dateTime, hourUtc, lean, multiple, nextOpen, pct, price, signedPct, timeLocal, timeUtc, trunc, usd, usdFloor, usdWhole } from "../src/lib/format.ts";

// Expected strings are the SPEC 7.2 and 7.3 figures ([C 4], [C 19]), not re-runs of the code.
test("amounts round to the cent where shown and floor where they bound", () => {
  assert.equal(usd(35372975n), "$35.37");
  assert.equal(usd(517816n), "$0.52");
  assert.equal(usd(35890791n), "$35.89");
  assert.equal(usd(35019245n), "$35.02");
  assert.equal(usdFloor(35019245n), "$35.01");
  assert.equal(usdFloor(35010000n), "$35.01");
  assert.equal(usdFloor(278623000n), "$278.62");
  assert.equal(usdWhole(10000000n), "$10");
});

test("chances, prices, moves and multiples read as in the sentence", () => {
  assert.equal(pct(253600, 1), "25.4%");
  assert.equal(pct(278600), "28%");
  assert.equal(price(8147000000000n), "$81,470");
  assert.equal(price(8451233000000n), "$84,512.33");
  assert.equal(signedPct(8400000000000n, 8147000000000n), "+3.1%");
  assert.equal(multiple(35372975n, 10000000n), "3.54x");
  assert.equal(lean(110000000n), "110");
});

test("ages, countdowns and UTC times", () => {
  assert.equal(age(172), "172 s ago");
  assert.equal(countdown(5 * 86400 + 22 * 3600 + 9), "5 d 22 h left");
  assert.equal(timeUtc(2139897821), "08:03:41\u00a0UTC");
  assert.equal(hourUtc(2139898500), "08:15");
  assert.equal(clockUtc(2139898500), "08:15\u00a0UTC");
});

// A time never breaks before "am", "pm" or "UTC": each is joined to its digits by U+00A0, and the one space a line may
// break at is the one before the bracket. The patterns hold in any zone the test runs in.
test("a time holds its day period and its UTC on one line", () => {
  const ts = 2139897821;
  assert.match(timeLocal(ts), /^\d{1,2}:\d\d\u00a0(am|pm)$/);
  assert.match(dateTime(ts), /, \d{1,2}:\d\d\u00a0(am|pm)$/);
  assert.match(atBoth(ts), /\d\u00a0(am|pm) \(\d\d:\d\d\u00a0UTC\)$/);
  assert.match(atBothSec(ts), /^\d{1,2}:\d\d:41\u00a0(am|pm) \(08:03:41\u00a0UTC\)$/);
  for (const s of [timeLocal(ts), dateTime(ts), atBoth(ts), atBothSec(ts)]) assert.doesNotMatch(s, /[\u202f ](am|pm|UTC)/);
});

test("a hash splits into a head of three and a tail of two", () => {
  assert.deepEqual(trunc("4xQabcdefghijklmnopqrstuvwxyz9f"), ["4xQ", "9f"]);
});

test("the next listing time is the top of the next hour, or 08:15 UTC when that comes first", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  assert.equal(nextOpen(Date.parse("2026-12-18T16:54:00Z")), at("2026-12-18T17:00:00Z"));
  assert.equal(nextOpen(Date.parse("2026-12-18T08:05:00Z")), at("2026-12-18T08:15:00Z"));
  assert.equal(nextOpen(Date.parse("2026-12-18T08:15:00Z")), at("2026-12-18T09:00:00Z"));
  assert.equal(nextOpen(Date.parse("2026-12-18T23:30:00Z")), at("2026-12-19T00:00:00Z"));
});
