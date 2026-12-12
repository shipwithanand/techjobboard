import assert from "node:assert/strict";
import { test } from "node:test";
import { mixCompanies } from "../lib/mix";

const H = 3_600_000;
const day0 = Date.UTC(2026, 11, 12);
const job = (company: string, hoursIntoDay: number, day = 0) => ({ company, t: day0 - day * 24 * H + hoursIntoDay * H });
const order = (xs: ReturnType<typeof job>[]) => mixCompanies(xs, (j) => j.company, (j) => j.t).map((j) => j.company).join("");

test("a batch from one company takes turns with other companies the same day", () => {
  const jobs = [...Array.from({ length: 5 }, () => job("A", 20)), job("B", 19), job("C", 18), job("B", 17)];
  assert.equal(order(jobs), "ABCABAAA");
});

test("newer days always come before older days", () => {
  const jobs = [job("A", 1, 0), job("A", 2, 0), job("B", 23, 1), job("C", 22, 1)];
  assert.equal(order(jobs), "AABC");
});
