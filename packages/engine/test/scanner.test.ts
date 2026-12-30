import { describe, expect, it } from "vitest";
import { JsonElementScanner, type ScanEvent } from "../src/json/scanner";

function scanInChunks(text: string, size: number): ScanEvent[] {
  const s = new JsonElementScanner();
  const out: ScanEvent[] = [];
  for (let i = 0; i < text.length; i += size) out.push(...s.feed(text.slice(i, i + size)));
  out.push(...s.end());
  return out;
}

const values = (ev: ScanEvent[]) => ev.filter((e) => e.type === "value").map((e) => (e as { value: unknown }).value);

describe("JsonElementScanner", () => {
  const tricky = [
    { a: 'brace } and bracket ] inside "quotes"', b: [1, 2, { c: "\\" }] },
    { s: 'escaped \\" quote', u: "उदाहरण ✓" },
    { n: -1.5e3, t: true, z: null },
  ];

  it("emits each element of a top-level array", () => {
    expect(values(scanInChunks(JSON.stringify(tricky), 1 << 20))).toEqual(tricky);
  });

  it("gives the same result for every chunk size from 1 to 17 characters", () => {
    const text = JSON.stringify(tricky, null, 2);
    for (let size = 1; size <= 17; size++) {
      expect(values(scanInChunks(text, size))).toEqual(tricky);
    }
  });

  it("emits array elements under top-level keys, and plain values with their key", () => {
    const doc = { semanticSegments: [{ x: 1 }, { x: 2 }], rawSignals: [], userLocationProfile: { p: [1] }, v: 3 };
    const ev = scanInChunks(JSON.stringify(doc), 5);
    expect(ev.filter((e) => e.type === "value")).toEqual([
      { type: "value", key: "semanticSegments", value: { x: 1 }, inArray: true },
      { type: "value", key: "semanticSegments", value: { x: 2 }, inArray: true },
      { type: "value", key: "userLocationProfile", value: { p: [1] }, inArray: false },
      { type: "value", key: "v", value: 3, inArray: false },
    ]);
    expect(ev.filter((e) => e.type === "arrayStart").map((e) => (e as { key: string }).key)).toEqual(["semanticSegments", "rawSignals"]);
  });

  it("handles a byte-order mark and primitive elements", () => {
    expect(values(scanInChunks('\uFEFF[1, "two", true ,null]', 3))).toEqual([1, "two", true, null]);
  });

  it("reports a truncated final element without losing earlier ones", () => {
    const s = new JsonElementScanner();
    const ev = [...s.feed('[{"a":1},{"a":2},{"a":'), ...s.end()];
    expect(values(ev)).toEqual([{ a: 1 }, { a: 2 }]);
    expect(ev.at(-1)).toMatchObject({ type: "error", reason: "truncated" });
    expect(s.complete).toBe(false);
  });

  it("skips a malformed element and carries on", () => {
    const ev = scanInChunks('[{"a":1},{"a":tru},{"a":3}]', 4);
    expect(values(ev)).toEqual([{ a: 1 }, { a: 3 }]);
    expect(ev.filter((e) => e.type === "error")).toHaveLength(1);
  });

  it("flags input that is not a JSON container", () => {
    const s = new JsonElementScanner();
    s.feed("hello");
    expect(s.invalid).toBe(true);
  });
});
