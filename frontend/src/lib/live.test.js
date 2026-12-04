import { describe, expect, it } from "vitest";
import { classMeta, directionLabel, evidenceUrl, formatVideoTime, helmetSummary, platesForDisplay, progressPct, uniqueViolations } from "./live";

describe("classMeta", () => {
  it("maps backend class names to traffic emoji", () => {
    expect(classMeta("Bike/Motorcycle").emoji).toBe("🏍️");
    expect(classMeta("Auto Rickshaw").label).toBe("Auto-rickshaw");
    expect(classMeta("Car").emoji).toBe("🚗");
    expect(classMeta("spaceship").label).toBe("Other");
  });
});

describe("evidenceUrl", () => {
  it("prefixes the backend URL", () => {
    expect(evidenceUrl("/evidence/plate-3.jpg?v=1")).toBe("http://localhost:8000/evidence/plate-3.jpg?v=1");
    expect(evidenceUrl(null)).toBeNull();
    expect(evidenceUrl("https://x.test/a.jpg")).toBe("https://x.test/a.jpg");
  });
});

describe("formatVideoTime", () => {
  it("formats seconds", () => {
    expect(formatVideoTime(0)).toBe("0:00");
    expect(formatVideoTime(75.9)).toBe("1:15");
    expect(formatVideoTime(3725)).toBe("1:02:05");
  });
});

describe("helmetSummary", () => {
  it("counts violations, compliant and pending riders", () => {
    const s = helmetSummary([
      { rider_helmet: "helmet", pillion_helmet: "none" },
      { rider_helmet: "no_helmet", has_violation: true },
      { rider_helmet: "unknown" },
      { rider_helmet: "helmet", pillion_helmet: "no_helmet" },
    ]);
    expect(s).toEqual({ checked: 4, violations: 2, compliant: 1, pending: 1, complianceRate: 33 });
    expect(helmetSummary([]).complianceRate).toBeNull();
  });
});

describe("platesForDisplay", () => {
  it("drops unread plates, keeps one per track, counted first", () => {
    const out = platesForDisplay([
      { track_id: 1, plate: "KA01AB1234", counted: false },
      { track_id: 2, plate: "not detected" },
      { track_id: 3, plate: "KA05NF9274", counted: true },
      { track_id: 1, plate: "KA01AB1235", counted: false },
    ]);
    expect(out.map((p) => p.plate)).toEqual(["KA05NF9274", "KA01AB1235"]);
  });
});

describe("uniqueViolations", () => {
  it("dedupes by track and role and infers the role", () => {
    const out = uniqueViolations([
      { track_id: 5, violation_type: "no_helmet_rider" },
      { track_id: 5, violation_type: "no_helmet_rider" },
      { track_id: 5, violation_type: "no_helmet_pillion" },
      { track_id: 9, role: "Rider" },
    ]);
    expect(out.map((v) => `${v.track_id}-${v.role}`)).toEqual(["9-Rider", "5-Rider", "5-Pillion"]);
  });
});

describe("directionLabel / progressPct", () => {
  it("labels directions", () => {
    expect(directionLabel("INBOUND").arrow).toBe("↓");
    expect(directionLabel("x").label).toBe("Crossed");
  });
  it("computes progress", () => {
    expect(progressPct({ frame: 363, total_frames: 726 })).toBe(50);
    expect(progressPct({ frame: 10, total_frames: 0 })).toBeNull();
  });
});
