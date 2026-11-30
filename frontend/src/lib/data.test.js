import { describe, expect, it } from "vitest";
import {
  buildReport,
  classKey,
  confidencePct,
  formatClock,
  formatDuration,
  formatPlate,
  hasPlate,
  helmetState,
  isViolation,
  mergeBy,
  normalizeCounts,
  reportToCsv,
} from "./data";

describe("normalizeCounts", () => {
  it("maps backend class names to UI keys and keeps the total", () => {
    const c = normalizeCounts({ Car: 7, "Bike/Motorcycle": 8, "Auto Rickshaw": 3, Van: 1, Others: 1, total: 20 });
    expect(c).toMatchObject({ car: 7, two_wheeler: 8, auto: 3, other: 2, total: 20 });
  });
  it("sums classes when total is missing", () => {
    expect(normalizeCounts({ Car: 2, Bus: 1 }).total).toBe(3);
  });
  it("handles empty input", () => {
    expect(normalizeCounts(undefined).total).toBe(0);
  });
});

describe("helmet + violations", () => {
  it("normalises helmet strings from live and summary payloads", () => {
    expect(helmetState("no_helmet")).toBe("no_helmet");
    expect(helmetState("No Helmet")).toBe("no_helmet");
    expect(helmetState("helmet")).toBe("helmet");
    expect(helmetState("none")).toBe("none");
    expect(helmetState("unknown")).toBe("unknown");
  });
  it("detects violations from flag, verdict or helmet state", () => {
    expect(isViolation({ has_violation: true })).toBe(true);
    expect(isViolation({ verdict: "VIOLATION (rider)" })).toBe(true);
    expect(isViolation({ rider_helmet: "helmet", pillion_helmet: "no_helmet" })).toBe(true);
    expect(isViolation({ rider_helmet: "helmet", pillion_helmet: "none", verdict: "COMPLIANT" })).toBe(false);
  });
});

describe("plates", () => {
  it("formats Indian plates for display", () => {
    expect(formatPlate("KA05NF9274")).toBe("KA 05 NF 9274");
    expect(formatPlate("ka 01 hr 4656")).toBe("KA 01 HR 4656");
    expect(formatPlate("22BH1234AA")).toBe("22BH1234AA");
  });
  it("treats placeholders as no plate", () => {
    expect(hasPlate("not detected")).toBe(false);
    expect(hasPlate("KA05NF9274")).toBe(true);
  });
  it("parses confidence in several formats", () => {
    expect(confidencePct("94.3%")).toBe(94.3);
    expect(confidencePct(0.943)).toBe(94.3);
    expect(confidencePct("")).toBeNull();
  });
});

describe("mergeBy", () => {
  it("updates rows by key and keeps order", () => {
    const out = mergeBy([{ track_id: 1, a: 1 }], [{ track_id: 1, b: 2 }, { track_id: 2 }], (r) => r.track_id);
    expect(out).toEqual([{ track_id: 1, a: 1, b: 2 }, { track_id: 2 }]);
  });
  it("returns the same array when nothing arrives", () => {
    const prev = [{ track_id: 1 }];
    expect(mergeBy(prev, [], (r) => r.track_id)).toBe(prev);
  });
});

describe("report + CSV", () => {
  const report = buildReport({
    counts: { Car: 1, "Auto Rickshaw": 2, total: 3 },
    plates: [{ track_id: 14, vehicle_class: "Car", plate: "KA05NF9274", confidence: 94.5 }, { plate: "not detected" }],
    twoWheelers: [{ track_id: 190, plate: "not detected", rider_helmet: "no_helmet", pillion_helmet: "none" }],
    pedestrians: { total: 7, unknown: 7 },
    generatedAt: "2026-11-29T21:40:20",
  });
  it("normalises counts, drops placeholder plates, derives violations", () => {
    expect(report.counts.auto).toBe(2);
    expect(report.plates).toHaveLength(1);
    expect(report.violations).toHaveLength(1);
  });
  it("exports autos correctly (regression: old export always wrote 0)", () => {
    const csv = reportToCsv(report);
    expect(csv).toContain("Auto-rickshaws,2");
    expect(csv).toContain("TOTAL,3");
    expect(csv).toContain("14,Car,KA05NF9274,94.5%");
    expect(csv).toContain("190,Bike/Motorcycle,not detected,no_helmet,none,VIOLATION");
  });
});

describe("time formatting", () => {
  it("formats durations", () => {
    expect(formatDuration(65)).toBe("01:05");
    expect(formatDuration(3725)).toBe("1:02:05");
  });
  it("accepts epoch ms, epoch s and junk", () => {
    expect(formatClock(1795958317000)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatClock(1795958317)).toBe(formatClock(1795958317000));
    expect(formatClock("")).toBe("");
  });
});

describe("classKey", () => {
  it("falls back to other", () => {
    expect(classKey("Tractor")).toBe("other");
  });
});
