import type {
  Evaluation,
  FewPointsStep,
  Finding,
  FormatId,
  Narrowing,
  ParseStats,
  Report,
  SensitivePlace,
} from "@whereleak/engine";

/** What to analyse: the person's own file, or the built-in invented person. */
export type Source = { kind: "file"; file: File } | { kind: "demo" };

export interface CleanChoice {
  places: SensitivePlace[];
  removeOvernight: boolean;
  blurMinutes: number;
  precisionDecimals: number | null;
  thinSeconds: number;
  removeIds: boolean;
  stripAndroidExtras: boolean;
}

export type Request =
  | { type: "analyse"; id: number; source: Source; timeZone: string }
  | { type: "fewPoints"; id: number; person: number }
  | { type: "clean"; id: number; choice: CleanChoice }
  /** Stop every job sent before this one. */
  | { type: "cancel"; id: number };

export type Stage = "reading" | "analysing" | "cleaning" | "attacking";

/** Interleaved lat, lng pairs, thinned for drawing. */
export type PointCloud = Float32Array;

export interface Person {
  userId: string | null;
  fixes: number;
  report: Report;
  findings: Finding[];
  points: PointCloud;
  fewPoints: FewPointsStep[] | null;
  /** How a stranger narrows the whole file down to one spot. */
  narrowing: Narrowing | null;
}

export interface Analysed {
  isDemo: boolean;
  fileName: string;
  format: FormatId;
  formatName: string;
  stats: ParseStats;
  warnings: string[];
  people: Person[];
  /** The person shown first: the one with the most data. */
  main: number;
  suggested: SensitivePlace[];
  ms: number;
}

export interface Hidden {
  lat: number;
  lng: number;
  radiusM: number;
}

export interface Cleaned {
  blob: Blob;
  fileName: string;
  removed: { inHole: number; overnight: number; thinned: number; androidExtras: number; memories: number; unchecked: number };
  identifiersRemoved: number;
  evaluation: Evaluation;
  /** The circles actually removed, so the replay can draw them. */
  holes: Hidden[];
  /** Cleaned points per person, same order as Analysed.people. */
  points: PointCloud[];
  ms: number;
}

export type Response =
  | { type: "progress"; id: number; stage: Stage; done: number; total: number }
  | { type: "analysed"; id: number; result: Analysed }
  | { type: "cleaned"; id: number; result: Cleaned }
  | { type: "fewPoints"; id: number; result: FewPointsStep[] | null }
  | { type: "error"; id: number; message: string; unknownFormat?: boolean };
