import { isSensitiveLabel } from "./coords";
import type { ParseSink } from "./sink";

export interface GpxPoint {
  tag: "trkpt" | "rtept" | "wpt";
  lat: string | null;
  lon: string | null;
  time: string | null;
  ele: string | null;
  name: string | null;
}

/** "oversize": an element too long to be a real point was skipped. */
export type GpxEvent = { type: "point"; point: GpxPoint } | { type: "segment" } | { type: "oversize" };

/** Longest single point element we buffer. Real ones are a few hundred characters. */
export const MAX_GPX_ELEMENT_CHARS = 1024 * 1024;

const OPEN = /<(trkpt|rtept|wpt|trkseg)\b/g;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag);
  return m ? m[1]! : null;
}

function child(body: string, name: string): string | null {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(body);
  if (!m) return null;
  const v = m[1]!.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(v);
  // CDATA is literal text: no entities to unescape inside it.
  return cdata ? cdata[1]!.trim() : unescapeXml(v);
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Streaming GPX reader: yields points as soon as their closing tag arrives. */
export class GpxScanner {
  private buf = "";

  constructor(private readonly maxElementChars = MAX_GPX_ELEMENT_CHARS) {}

  feed(chunk: string): GpxEvent[] {
    this.buf += chunk;
    return this.drain(false);
  }

  end(): { events: GpxEvent[]; truncated: boolean } {
    const events = this.drain(true);
    const truncated = /<(trkpt|rtept|wpt)\b/.test(this.buf);
    this.buf = "";
    return { events, truncated };
  }

  private drain(final: boolean): GpxEvent[] {
    const out: GpxEvent[] = [];
    const b = this.buf;
    let consumed = 0;
    let pending = -1; // start of an element whose end hasn't arrived yet
    const noClose = new Set<string>(); // tags with no closing tag left in the buffer
    OPEN.lastIndex = 0;
    for (;;) {
      const m = OPEN.exec(b);
      if (!m) break;
      const tag = m[1]!;
      const start = m.index;
      const gt = b.indexOf(">", start);
      // An element still open far beyond any real point's size is skipped. Without this, one
      // element that never closes would hold the rest of the file in memory.
      const tooLong = b.length - start > this.maxElementChars;
      if (gt < 0) {
        if (tooLong) {
          out.push({ type: "oversize" });
          consumed = b.length;
        } else pending = start;
        break;
      }
      if (tag === "trkseg") {
        out.push({ type: "segment" });
        consumed = gt + 1;
        OPEN.lastIndex = consumed;
        continue;
      }
      const head = b.slice(start, gt + 1);
      let body = "";
      let end: number;
      if (head.endsWith("/>")) end = gt + 1;
      else {
        const close = noClose.has(tag) ? -1 : b.indexOf(`</${tag}>`, gt);
        if (close < 0) {
          noClose.add(tag);
          if (tooLong) {
            out.push({ type: "oversize" });
            consumed = gt + 1;
            OPEN.lastIndex = consumed;
            continue;
          }
          pending = start;
          break;
        }
        body = b.slice(gt + 1, close);
        end = close + tag.length + 3;
      }
      out.push({
        type: "point",
        point: {
          tag: tag as GpxPoint["tag"],
          lat: attr(head, "lat"),
          lon: attr(head, "lon"),
          time: child(body, "time"),
          ele: child(body, "ele"),
          name: child(body, "name"),
        },
      });
      consumed = end;
      OPEN.lastIndex = end;
    }
    if (final) this.buf = b.slice(pending >= 0 ? pending : b.length);
    else if (pending >= 0) this.buf = b.slice(pending);
    else {
      // No open element: keep only a possible partial tag at the very end.
      const lt = b.lastIndexOf("<");
      const partial = lt >= consumed && b.length - lt <= this.maxElementChars;
      this.buf = b.slice(partial ? lt : b.length);
    }
    return out;
  }
}

export function readGpxPoint(p: GpxPoint, sink: ParseSink): void {
  sink.stats.elements++;
  const coord = sink.coord({ lat: p.lat, lng: p.lon });
  if (!coord) return;
  if (p.tag === "wpt" && isSensitiveLabel(p.name)) sink.addLabel({ ...coord, label: p.name, userId: null });
  const when = p.time ? sink.time(p.time) : null;
  if (!when) {
    // Waypoints and planned routes often have no time; they are not visits.
    if (p.tag === "trkpt") sink.skip("missing_time");
    return;
  }
  sink.fix(null, when.t, when.off, coord);
}
