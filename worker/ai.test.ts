import { expect, test } from "bun:test";
import { ANCHOR, GATED_MAX, MAX_SCORE, calibrate, clueScore, fitCalibration } from "./ai.ts";

test("the curve keeps order, ends and the anchor", () => {
  expect(calibrate(ANCHOR)).toBe(4);
  expect(calibrate(0)).toBe(0);
  expect(calibrate(1)).toBe(100);
  const xs = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map((p) => calibrate(p));
  expect([...xs].sort((a, b) => a - b)).toEqual(xs);
});

test("no clue scores 100, since that would mean it's the hidden word itself", () => {
  expect(clueScore(1, 1, 3, 0)).toBe(MAX_SCORE);
  expect(clueScore(0.999, 0.9, 1.5, 0.3)).toBe(99);
});

test("clues that miss the gate stop at 94", () => {
  expect(clueScore(0.95, 0.1, 1.5, 0.3)).toBe(GATED_MAX);
  expect(clueScore(0.9, 0.4, 1.5, 0.3)).toBe(calibrate(0.9, 1.5));
  expect(clueScore(0.3, 0.1, 1.5, 0.3)).toBe(calibrate(0.3, 1.5)); // low scores aren't touched
});

const min = (assoc: number, perfect: number, target: number) => ({ assoc, perfect, target, kind: "min" as const });
const max = (assoc: number, perfect: number, target: number) => ({ assoc, perfect, target, kind: "max" as const });
const holds = (r: ReturnType<typeof min | typeof max>, slope: number, gate: number) => {
  const s = clueScore(r.assoc, r.perfect, slope, gate);
  return r.kind === "min" ? s >= r.target : s <= r.target;
};

test("fit meets every min with the smallest slope", () => {
  const rules = [min(0.82, 0.6, 95), min(0.55, 0.5, 90), min(0.9, 0.7, 50)];
  const { slope, gate, conflict, impossible } = fitCalibration(rules, 1);
  expect(conflict).toBeNull();
  expect(impossible).toEqual([]);
  for (const r of rules) expect(holds(r, slope, gate)).toBe(true);
});

test("the gate keeps a strong association under 95 while a near-perfect clue reaches it", () => {
  // ocean: Jev rates the association higher than liquid, but not near-perfect.
  const rules = [min(0.88, 0.6, 95), min(0.63, 0.35, 90), max(0.94, 0.12, 94)];
  const { slope, gate, conflict } = fitCalibration(rules, 1);
  expect(conflict).toBeNull();
  expect(gate).toBeGreaterThan(0.12);
  expect(gate).toBeLessThan(0.35);
  for (const r of rules) expect(holds(r, slope, gate)).toBe(true);
});

test("a max under 94 bounds the slope, and clashes when Jev rates it above a min", () => {
  expect(fitCalibration([min(0.8, 0.6, 90), max(0.5, 0.1, 80)], 1).conflict).toBeNull();
  const a = min(0.6, 0.6, 90);
  const b = max(0.7, 0.1, 80);
  expect(fitCalibration([a, b], 1).conflict).toEqual({ min: a, max: b });
});

test("pairs Jev rates as unrelated can't be lifted", () => {
  expect(fitCalibration([min(0.02, 0.5, 95)]).impossible).toHaveLength(1);
});
