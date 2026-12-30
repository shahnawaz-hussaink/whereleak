/** Formats the engine can read and write. */
export type FormatId =
  | "google-ios" // iPhone Timeline export: top-level list, "geo:lat,lng"
  | "google-android" // Android Timeline export: semanticSegments, "lat°, lng°"
  | "google-records" // Takeout Records.json: locations[], latitudeE7
  | "google-semantic" // Takeout Semantic Location History: timelineObjects[]
  | "gpx"
  | "csv"; // user_id,timestamp,lat,lng

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * A single timestamped fix. `off` is the local UTC offset in minutes that
 * applied when the fix was recorded (e.g. 330 for India).
 */
export interface Fix extends LatLng {
  t: number;
  off: number;
  acc?: number;
}

/** A stay at a place, as stated by the file (Google "visit") or derived from fixes. */
export interface Stay extends LatLng {
  start: number;
  end: number;
  /** Local offset (minutes) at the start of the stay. */
  off: number;
  /** Local offset (minutes) at the end, when it differs from the start (a clock change). */
  endOff?: number;
  placeId?: string;
  /** A label the source file itself attaches, such as Google's "HOME". */
  label?: string;
  source: "file" | "derived";
  /** Longest gap between consecutive fixes inside the stay, ms (derived stays only). */
  maxGapMs?: number;
}

/** A movement between two places, as stated by the file. */
export interface Move {
  start: number;
  end: number;
  off: number;
  from: LatLng;
  to: LatLng;
  distanceM?: number;
  mode?: string;
}

/** Columnar storage for fixes, so 300 MB files don't create millions of objects. */
export interface FixColumns {
  n: number;
  t: Float64Array;
  lat: Float64Array;
  lng: Float64Array;
  off: Int16Array;
}

export interface Dataset {
  /** CSV user_id, or null for single-person files. */
  userId: string | null;
  fixes: FixColumns;
  stays: Stay[];
  moves: Move[];
}

export type SkipReason =
  | "malformed_json"
  | "truncated"
  | "missing_time" // missing, unreadable, or outside 1995-2100
  | "implausible_time" // a stay or move lasting over 31 days
  | "missing_coords"
  | "bad_coords"
  | "bad_row"
  | "unknown_element";

export interface ParseStats {
  /** Top-level elements read (segments, rows, track points…). */
  elements: number;
  /** Location records accepted (fixes, stays, moves). */
  records: number;
  skipped: number;
  skippedByReason: Partial<Record<SkipReason, number>>;
  /** True when no time zone was in the file and one had to be assumed. */
  timeZoneAssumed: boolean;
  assumedTimeZone: string | null;
  /** Android extras that a stranger could also read. */
  hasRawSignals: boolean;
  hasProfile: boolean;
}

/** Something the file says outright, such as Google's own "Home" label. */
export interface FileLabel extends LatLng {
  label: string;
  placeId?: string;
  userId: string | null;
}

export interface ParseResult {
  format: FormatId;
  datasets: Dataset[];
  stats: ParseStats;
  labels: FileLabel[];
  warnings: Warning[];
}

export type WarningCode =
  | "time_zone_assumed"
  | "file_truncated"
  | "records_skipped"
  | "long_gaps"
  | "little_data"
  | "multiple_users";

export interface Warning {
  code: WarningCode;
  values?: Record<string, string | number>;
}

export type Confidence = "low" | "medium" | "high";
