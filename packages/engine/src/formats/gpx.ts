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

export type GpxEvent = { type: "point"; point: GpxPoint } | { type: "segment" };

const OPEN = /<(trkpt|rtept|wpt|trkseg)\b/g;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag);
  return m ? m[1]! : null;
}

function child(body: string, name: string): string | null {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(body);
  return m ? unescapeXml(m[1]!.replace(/^<!\[CDATA\[|\]\]>$/g, "").trim()) : null;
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
    OPEN.lastIndex = 0;
    for (;;) {
      const m = OPEN.exec(b);
      if (!m) break;
      const tag = m[1]!;
      const start = m.index;
      const gt = b.indexOf(">", start);
      if (gt < 0) {
        pending = start;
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
        const close = b.indexOf(`</${tag}>`, gt);
        if (close < 0) {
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
      this.buf = b.slice(Math.max(consumed, lt >= consumed ? lt : b.length));
    }
    return out;
  }
}

export function readGpxPoint(p: GpxPoint, sink: ParseSink): void {
  sink.stats.elements++;
  const coord = sink.coord({ lat: p.lat, lng: p.lon });
  if (!coord) return;
  if (p.tag === "wpt" && isSensitiveLabel(p.name)) sink.labels.push({ ...coord, label: p.name, userId: null });
  const when = p.time ? sink.time(p.time) : null;
  if (!when) {
    // Waypoints and planned routes often have no time; they are not visits.
    if (p.tag === "trkpt") sink.skip("missing_time");
    return;
  }
  sink.fix(null, when.t, when.off, coord);
}
