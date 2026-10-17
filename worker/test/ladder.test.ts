import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseFor, stepFor } from "../src/lib/ladder.ts";

const v = JSON.parse(readFileSync(new URL("../../vectors/ladder.json", import.meta.url), "utf8"));

test("the step rule reproduces the [C 7] table", () => {
  const t = v.step_table;
  assert.equal(t.rows.length, 5);
  for (const r of t.rows) {
    const step = stepFor(Number(t.S_usd), t.sigma, Number(r.days) / 365);
    assert.equal(String(step), r.step_usd, `${r.days} d`);
    assert.equal(String(baseFor(Number(t.S_usd), step!)), r.base_usd, `${r.days} d`);
  }
});

test("the step rule reproduces the spec ladders of the four postable fits", () => {
  const sUsd = Number(v.spec.S_u) / 1e8;
  const names = Object.keys(v.spec.expiries);
  assert.equal(names.length, 4);
  for (const name of names) {
    const e = v.spec.expiries[name];
    const step = stepFor(sUsd, e.sigma_atm, e.T_years);
    assert.equal(String(step), e.step_usd, name);
    assert.equal(String(baseFor(sUsd, step!)), e.base_usd, name);
  }
});
