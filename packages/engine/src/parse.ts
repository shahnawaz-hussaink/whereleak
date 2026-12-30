import { CsvScanner, csvColumns, readCsvRow, type CsvColumns } from "./formats/csv";
import { DETECT_BYTES, detectFormat } from "./formats/detect";
import { readAndroid, readIos, readRecords, readSemantic } from "./formats/google";
import { GpxScanner, readGpxPoint } from "./formats/gpx";
import { ParseSink } from "./formats/sink";
import { JsonElementScanner, type ScanEvent } from "./json/scanner";
import { ZoneResolver } from "./time";
import type { FormatId, ParseResult, Warning } from "./types";

export interface ParseOptions {
  /** Skip detection. */
  format?: FormatId;
  fileName?: string;
  /**
   * IANA zone used only for records whose file states no offset
   * (Records.json, GPX, some CSVs). Defaults to UTC, with a warning.
   */
  timeZone?: string;
}

export class FormatError extends Error {
  constructor(readonly code: "unknown_format" | "not_location_data") {
    super(code === "unknown_format" ? "Could not recognise this file's format." : "This file has no location records.");
  }
}

type JsonReader = (key: string | null, value: unknown, sink: ParseSink) => void;
const JSON_READERS: Partial<Record<FormatId, JsonReader>> = {
  "google-ios": readIos,
  "google-android": readAndroid,
  "google-records": readRecords,
  "google-semantic": readSemantic,
};

/**
 * Incremental parser. Push text chunks as they arrive (the worker reads the
 * file as a stream), then call finish(). Never throws on bad records; only
 * on a file that is not location data at all.
 */
export class Parser {
  private head = "";
  private format: FormatId | null;
  private readonly sink: ParseSink;
  private json: JsonElementScanner | null = null;
  private gpx: GpxScanner | null = null;
  private csv: CsvScanner | null = null;
  private csvCols: CsvColumns | null = null;
  private csvHeaderSeen = false;
  private bytes = 0;

  constructor(private readonly opts: ParseOptions = {}) {
    const zone = opts.timeZone && ZoneResolver.isValid(opts.timeZone) ? opts.timeZone : "UTC";
    this.sink = new ParseSink(new ZoneResolver(zone));
    this.format = opts.format ?? null;
  }

  /** Characters consumed so far, for progress bars. */
  get consumed(): number {
    return this.bytes;
  }

  push(chunk: string): void {
    this.bytes += chunk.length;
    if (!this.format) {
      this.head += chunk;
      if (this.head.length < DETECT_BYTES) return;
      this.start();
      const h = this.head;
      this.head = "";
      this.dispatch(h);
      return;
    }
    if (!this.json && !this.gpx && !this.csv) this.start();
    this.dispatch(chunk);
  }

  private start(): void {
    if (!this.format) {
      this.format = detectFormat(this.head, this.opts.fileName);
      if (!this.format) throw new FormatError("unknown_format");
    }
    if (this.format === "gpx") this.gpx = new GpxScanner();
    else if (this.format === "csv") this.csv = new CsvScanner();
    else this.json = new JsonElementScanner();
  }

  private dispatch(chunk: string): void {
    if (this.json) this.onJson(this.json.feed(chunk));
    else if (this.gpx) for (const e of this.gpx.feed(chunk)) this.onGpx(e);
    else if (this.csv) for (const r of this.csv.feed(chunk)) this.onCsv(r);
  }

  private onJson(events: ScanEvent[]): void {
    const read = JSON_READERS[this.format!]!;
    for (const e of events) {
      if (e.type === "value") read(e.key, e.value, this.sink);
      else if (e.type === "error") {
        this.sink.stats.elements++;
        this.sink.skip(e.reason);
        if (e.reason === "truncated") this.sink.truncated = true;
      }
    }
  }

  private onGpx(e: ReturnType<GpxScanner["feed"]>[number]): void {
    if (e.type === "point") readGpxPoint(e.point, this.sink);
    else if (e.type === "oversize") {
      this.sink.stats.elements++;
      this.sink.skip("bad_row");
    }
  }

  private onCsv(row: string[]): void {
    if (!this.csvHeaderSeen) {
      this.csvHeaderSeen = true;
      this.csvCols = csvColumns(row);
      if (!this.csvCols) throw new FormatError("unknown_format");
      return;
    }
    readCsvRow(row, this.csvCols!, this.sink);
  }

  finish(): ParseResult {
    if (!this.format || (!this.json && !this.gpx && !this.csv)) {
      this.start();
      const h = this.head;
      this.head = "";
      this.dispatch(h);
    }
    if (this.json) {
      this.onJson(this.json.end());
      if (this.json.invalid) throw new FormatError("unknown_format");
      if (!this.json.complete || this.json.aborted) this.sink.truncated = true;
    } else if (this.gpx) {
      const { events, truncated } = this.gpx.end();
      for (const e of events) this.onGpx(e);
      if (truncated) {
        this.sink.truncated = true;
        this.sink.skip("truncated");
      }
    } else if (this.csv) {
      for (const r of this.csv.end()) this.onCsv(r);
    }

    const s = this.sink;
    const datasets = [...s.users.values()].map((u) => u.finish()).filter((d) => d.fixes.n > 0 || d.stays.length > 0);
    const warnings: Warning[] = [];
    if (s.stats.timeZoneAssumed) warnings.push({ code: "time_zone_assumed", values: { zone: s.stats.assumedTimeZone ?? "UTC" } });
    if (s.truncated) warnings.push({ code: "file_truncated" });
    if (s.stats.skipped > 0) warnings.push({ code: "records_skipped", values: { count: s.stats.skipped } });
    if (datasets.length > 1) warnings.push({ code: "multiple_users", values: { count: datasets.length } });
    return { format: this.format!, datasets, stats: s.stats, labels: s.labels, warnings };
  }
}

/** Parse a whole string (tests, small files). */
export function parseString(text: string, opts: ParseOptions = {}): ParseResult {
  const p = new Parser(opts);
  p.push(text);
  return p.finish();
}

/** Parse from any sequence of text chunks. */
export async function parseChunks(chunks: AsyncIterable<string> | Iterable<string>, opts: ParseOptions = {}): Promise<ParseResult> {
  const p = new Parser(opts);
  for await (const c of chunks) p.push(c);
  return p.finish();
}
