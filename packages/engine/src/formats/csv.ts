import type { ParseSink } from "./sink";

/** Splits a CSV stream into rows, handling quotes, CRLF and newlines inside quotes. */
export class CsvScanner {
  private buf = "";
  private inQuote = false;
  private scanFrom = 0;

  feed(chunk: string): string[][] {
    this.buf += chunk;
    return this.drain(false);
  }

  end(): string[][] {
    return this.drain(true);
  }

  private drain(final: boolean): string[][] {
    const rows: string[][] = [];
    const b = this.buf;
    let lineStart = 0;
    let i = this.scanFrom;
    for (; i < b.length; i++) {
      const c = b.charCodeAt(i);
      if (c === 34) this.inQuote = !this.inQuote;
      else if (c === 10 && !this.inQuote) {
        const line = b.slice(lineStart, i).replace(/\r$/, "");
        if (line.trim() !== "") rows.push(splitCsvLine(line));
        lineStart = i + 1;
      }
    }
    if (final) {
      const line = b.slice(lineStart).replace(/\r$/, "");
      if (line.trim() !== "") rows.push(splitCsvLine(line));
      this.buf = "";
      this.scanFrom = 0;
    } else {
      this.buf = b.slice(lineStart);
      this.scanFrom = this.buf.length;
    }
    return rows;
  }
}

export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function csvField(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export interface CsvColumns {
  user: number;
  time: number;
  lat: number;
  lng: number;
}

/** Map header names to columns. Accepts common aliases. */
export function csvColumns(header: string[]): CsvColumns | null {
  const h = header.map((x) => x.trim().toLowerCase().replace(/^\uFEFF/, ""));
  const find = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const cols = {
    user: find("user_id", "userid", "user", "uid", "rider_id", "driver_id"),
    time: find("timestamp", "time", "datetime", "ts", "recorded_at"),
    lat: find("lat", "latitude"),
    lng: find("lng", "lon", "long", "longitude"),
  };
  return cols.lat >= 0 && cols.lng >= 0 && cols.time >= 0 ? cols : null;
}

export function looksLikeCsvHeader(line: string): boolean {
  return csvColumns(splitCsvLine(line)) !== null;
}

export function readCsvRow(row: string[], cols: CsvColumns, sink: ParseSink): void {
  sink.stats.elements++;
  if (row.length < 3) return sink.skip("bad_row");
  const user = cols.user >= 0 ? (row[cols.user]?.trim() ?? "") || null : null;
  const when = sink.time(row[cols.time]);
  if (!when) return sink.skip("missing_time");
  const p = sink.coord({ lat: row[cols.lat], lng: row[cols.lng] });
  if (p) sink.fix(user, when.t, when.off, p);
}
