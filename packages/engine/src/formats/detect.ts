import type { FormatId } from "../types";
import { looksLikeCsvHeader } from "./csv";

/** How many characters of the file `detectFormat` wants to see. */
export const DETECT_BYTES = 64 * 1024;

/**
 * Guess the format from the start of the file. Returns null when it can't
 * tell; callers should then ask the user rather than guess.
 */
export function detectFormat(head: string, fileName?: string): FormatId | null {
  const s = head.replace(/^\uFEFF/, "").trimStart();
  const name = (fileName ?? "").toLowerCase();

  if (s.startsWith("<")) return /<gpx\b/i.test(s) || name.endsWith(".gpx") ? "gpx" : null;

  if (s.startsWith("[")) {
    if (/"(visit|activity|timelinePath|timelineMemory)"\s*:/.test(s) || /"geo:/.test(s)) return "google-ios";
    if (/^\[\s*\]?\s*$/.test(s)) return "google-ios"; // empty list
    return null;
  }

  if (s.startsWith("{")) {
    if (/"(semanticSegments|rawSignals|userLocationProfile)"\s*:/.test(s)) return "google-android";
    if (/"timelineObjects"\s*:/.test(s)) return "google-semantic";
    if (/"locations"\s*:/.test(s) && /"(latitudeE7|timestampMs|timestamp)"/.test(s)) return "google-records";
    if (/"locations"\s*:\s*\[\s*\]/.test(s)) return "google-records";
    return null;
  }

  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  if (looksLikeCsvHeader(firstLine)) return "csv";
  return null;
}

export const FORMAT_NAMES: Record<FormatId, string> = {
  "google-ios": "Google Timeline (iPhone)",
  "google-android": "Google Timeline (Android)",
  "google-records": "Google Takeout Records.json",
  "google-semantic": "Google Takeout Semantic Location History",
  gpx: "GPX track",
  csv: "CSV (user_id, timestamp, lat, lng)",
};
