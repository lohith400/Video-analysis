import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseAnalyticsResponse, parseCsv, parseTrafficLogText } from "./trafficLog";

const fixture = readFileSync(fileURLToPath(new URL("./__fixtures__/traffic_log.csv", import.meta.url)), "utf8");

describe("parseCsv", () => {
  it("handles quotes, escaped quotes and CRLF", () => {
    expect(parseCsv('a,"b,c","d""e"\r\n1,2,3\n')).toEqual([
      ["a", "b,c", 'd"e'],
      ["1", "2", "3"],
    ]);
  });
});

describe("traffic_log.csv", () => {
  const { series, report } = parseTrafficLogText(fixture);
  it("reads the time series", () => {
    expect(series.length).toBe(4);
    expect(series[3]).toMatchObject({ total: 3, car: 1, two_wheeler: 1, auto: 1, plates: 2, pedestrians: 1 });
  });
  it("reads the final report", () => {
    expect(report.counts).toMatchObject({ total: 18, car: 7, two_wheeler: 8, auto: 3 });
    expect(report.pedestrians.total).toBe(7);
    expect(report.plates[0]).toMatchObject({ track_id: "1", plate: "KA05HI2091", confidence: "94.3%" });
    expect(report.twoWheelers.find((t) => t.track_id === "190").violation).toBe(true);
    expect(report.perVehicle).toHaveLength(2);
  });
});

describe("GET /analytics rows (csv.DictReader output)", () => {
  it("rebuilds the report from dict rows", () => {
    const lines = parseCsv(fixture);
    const header = lines[0];
    const rows = lines
      .slice(1)
      .filter((l) => l.length > 1 || l[0])
      .map((cells) => {
        const r = Object.fromEntries(header.map((h, i) => [h, cells[i] ?? null]));
        if (cells.length > header.length) r.null = cells.slice(header.length);
        return r;
      });
    const { series, report } = parseAnalyticsResponse({ rows });
    expect(series.length).toBe(4);
    expect(report.counts.total).toBe(18);
    expect(report.twoWheelers.length).toBe(3);
    expect(report.violations.map((v) => v.track_id)).toEqual(["190"]);
  });
  it("returns an empty result for no rows", () => {
    expect(parseAnalyticsResponse({ rows: [] })).toEqual({ series: [], report: null });
  });
});
