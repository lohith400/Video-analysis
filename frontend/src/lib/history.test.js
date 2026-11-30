import { beforeEach, describe, expect, it } from "vitest";
import { loadHistory, removeSession, saveSession } from "./history";

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

describe("session history", () => {
  it("saves newest first and dedupes by generatedAt", () => {
    saveSession({ generatedAt: "a", vehicleCounts: { total: 1 } });
    saveSession({ generatedAt: "b", vehicleCounts: { total: 2 } });
    saveSession({ generatedAt: "a", vehicleCounts: { total: 3 } });
    const h = loadHistory();
    expect(h.map((e) => e.id)).toEqual(["a", "b"]);
    expect(h[0].report.vehicleCounts.total).toBe(3);
  });
  it("does not save the same results twice in a row (page reload after a run)", () => {
    expect(saveSession({ vehicleCounts: { total: 3 }, plates: ["KA05NF9274"] }).saved).toBe(true);
    expect(saveSession({ vehicleCounts: { total: 3 }, plates: ["KA05NF9274"] }).saved).toBe(false);
    expect(loadHistory()).toHaveLength(1);
  });
  it("keeps at most 15 sessions", () => {
    for (let i = 0; i < 20; i++) saveSession({ generatedAt: String(i), vehicleCounts: { total: i } });
    expect(loadHistory()).toHaveLength(15);
  });
  it("removes a session", () => {
    saveSession({ generatedAt: "x" });
    expect(removeSession("x")).toEqual([]);
  });
  it("survives corrupt storage", () => {
    localStorage.setItem("iris.sessionHistory.v1", "{not json");
    expect(loadHistory()).toEqual([]);
  });
});
