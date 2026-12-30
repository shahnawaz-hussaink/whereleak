import type { ParseSink } from "./sink";

/** No real row is this long; past it, an unclosed quote is swallowing the file. */
export const MAX_CSV_ROW_CHARS = 1024 * 1024;

/**
 * Splits a CSV stream into rows. Follows RFC 4180: a quote only opens a
 * quoted field at the very start of a field, so a stray quote such as
 * 5ft 11" is plain text. A quoted field may hold commas and newlines; one
 * that never closes is cut off at the next newline after 1 MB, so a single
 * bad quote can't turn the rest of the file into one row.
 */
export class CsvScanner {
  private buf = "";
  private inQuote = false;
  private fieldStart = true;
  private quoteStart = -1;
  private scanFrom = 0;

  constructor(private readonly maxRowChars = MAX_CSV_ROW_CHARS) {}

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
    const n = b.length;
    let lineStart = 0;
    const emit = (endExclusive: number) => {
      const line = b.slice(lineStart, endExclusive).replace(/\r$/, "");
      if (line.trim() !== "") rows.push(splitCsvLine(line));
    };
    let i = this.scanFrom;
    for (; i < n; i++) {
      const c = b.charCodeAt(i);
      if (this.inQuote) {
        if (c === 34) {
          if (i + 1 >= n && !final) break; // can't tell "" from a closing quote yet
          if (b.charCodeAt(i + 1) === 34) i++;
          else this.inQuote = false;
        } else if (i - lineStart > this.maxRowChars) {
          // Unclosed quote: end this row at the first newline after the quote.
          const nl = b.indexOf("\n", this.quoteStart);
          if (nl < 0 || nl >= i) continue;
          emit(nl);
          lineStart = nl + 1;
          i = nl;
          this.inQuote = false;
          this.fieldStart = true;
        }
        continue;
      }
      if (c === 34 && this.fieldStart) {
        this.inQuote = true;
        this.quoteStart = i;
        this.fieldStart = false;
      } else if (c === 44) this.fieldStart = true;
      else if (c === 10) {
        emit(i);
        lineStart = i + 1;
        this.fieldStart = true;
      } else if (c !== 13) this.fieldStart = false;
    }
    if (final) {
      emit(n);
      this.buf = "";
      this.scanFrom = 0;
      this.inQuote = false;
      this.fieldStart = true;
    } else {
      this.buf = b.slice(lineStart);
      this.scanFrom = i - lineStart;
      if (this.quoteStart >= 0) this.quoteStart -= lineStart;
    }
    return rows;
  }
}

/** Split one CSV row. A quote opens a quoted field only at the start of a field. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  let atStart = true;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"' && atStart) {
      q = true;
      atStart = false;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
      atStart = true;
    } else {
      cur += ch;
      atStart = false;
    }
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
