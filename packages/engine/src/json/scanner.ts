/**
 * Streaming element scanner for the shapes Google exports use:
 *
 *   [ el, el, … ]                         → each el, key = null
 *   { "k": [ el, el, … ], "k2": value }   → each el with key "k"; value with key "k2"
 *
 * It tracks only brackets and strings to find element boundaries, then hands
 * each element to JSON.parse. Memory use is one element at a time, so a
 * 300 MB file never becomes one string or one object tree. A broken element
 * is reported and skipped; scanning carries on.
 */

export type ScanEvent =
  | { type: "value"; key: string | null; value: unknown; inArray: boolean }
  | { type: "arrayStart"; key: string }
  | { type: "arrayEnd"; key: string }
  | { type: "error"; key: string | null; reason: "malformed_json" | "truncated" };

type State = "root" | "elem" | "key" | "keystr" | "colon" | "value" | "capture" | "done" | "invalid";

/**
 * No real element is anywhere near this size. Past it, the file is broken
 * (an unclosed string or bracket swallows the rest), so stop instead of
 * holding and rescanning hundreds of megabytes.
 */
export const MAX_ELEMENT_CHARS = 32 * 1024 * 1024;

const WS = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 0xfeff;
const QUOTE = 34;
const BACKSLASH = 92;

export class JsonElementScanner {
  private buf = "";
  private pos = 0;
  private state: State = "root";
  rootKind: "[" | "{" | null = null;
  private inKeyArray = false;
  private currentKey: string | null = null;
  // capture state
  private capStart = 0;
  private capDepth = 0;
  private capInStr = false;
  private capPrimitive = false;
  private keyStart = 0;
  /** True once the closing bracket of the root was seen. */
  complete = false;
  /** True if the input did not start with [ or {. */
  invalid = false;
  /** True if scanning stopped early because an element never ended. */
  aborted = false;

  constructor(private readonly maxElementChars = MAX_ELEMENT_CHARS) {}

  feed(chunk: string): ScanEvent[] {
    this.buf = this.pos === 0 && this.buf === "" ? chunk : this.buf + chunk;
    const out: ScanEvent[] = [];
    this.run(out);
    return out;
  }

  /** Call once at end of input. */
  end(): ScanEvent[] {
    const out: ScanEvent[] = [];
    if (this.state === "capture") {
      if (this.capPrimitive && this.capDepth === 0 && !this.capInStr) {
        this.finishCapture(this.buf.length, out);
      } else {
        out.push({ type: "error", key: this.elementKey(), reason: "truncated" });
      }
    }
    this.buf = "";
    this.pos = 0;
    return out;
  }

  private elementKey(): string | null {
    return this.rootKind === "{" ? this.currentKey : null;
  }

  private run(out: ScanEvent[]): void {
    const b = this.buf;
    const n = b.length;
    let i = this.pos;

    loop: while (i < n) {
      switch (this.state) {
        case "root": {
          const c = b.charCodeAt(i);
          if (WS(c)) i++;
          else if (c === 91) {
            this.rootKind = "[";
            this.state = "elem";
            i++;
          } else if (c === 123) {
            this.rootKind = "{";
            this.state = "key";
            i++;
          } else {
            this.state = "invalid";
            this.invalid = true;
          }
          break;
        }
        case "elem": {
          const c = b.charCodeAt(i);
          if (WS(c) || c === 44) i++;
          else if (c === 93) {
            i++;
            if (this.inKeyArray) {
              this.inKeyArray = false;
              out.push({ type: "arrayEnd", key: this.currentKey! });
              this.state = "key";
            } else {
              this.state = "done";
              this.complete = true;
            }
          } else if (c === 125) {
            // A "}" where an element should start: the file is broken here.
            i++;
            out.push({ type: "error", key: this.elementKey(), reason: "malformed_json" });
            if (this.inKeyArray) {
              // {"k":[ … } — treat as the array and the root both closing early.
              this.inKeyArray = false;
              out.push({ type: "arrayEnd", key: this.currentKey! });
              this.state = "done";
            }
          } else this.startCapture(i);
          break;
        }
        case "key": {
          const c = b.charCodeAt(i);
          if (WS(c) || c === 44) i++;
          else if (c === 125) {
            i++;
            this.state = "done";
            this.complete = true;
          } else if (c === QUOTE) {
            this.keyStart = i;
            this.state = "keystr";
            i++;
          } else i++; // stray character: tolerate
          break;
        }
        case "keystr": {
          const q = findClosingQuote(b, i);
          if (q < 0) {
            i = n;
            break;
          }
          try {
            this.currentKey = JSON.parse(b.slice(this.keyStart, q + 1)) as string;
          } catch {
            this.currentKey = b.slice(this.keyStart + 1, q);
          }
          i = q + 1;
          this.state = "colon";
          break;
        }
        case "colon": {
          const c = b.charCodeAt(i);
          i++;
          if (c === 58) this.state = "value";
          break;
        }
        case "value": {
          const c = b.charCodeAt(i);
          if (WS(c)) i++;
          else if (c === 91) {
            i++;
            this.inKeyArray = true;
            this.state = "elem";
            out.push({ type: "arrayStart", key: this.currentKey! });
          } else this.startCapture(i);
          break;
        }
        case "capture": {
          i = this.scanCapture(b, i, out);
          break;
        }
        case "done":
        case "invalid":
          i = n;
          break loop;
      }
    }

    // An element that never ends: give up on the rest of the file.
    const openFrom = this.state === "capture" ? this.capStart : this.state === "keystr" ? this.keyStart : -1;
    if (openFrom >= 0 && b.length - openFrom > this.maxElementChars) {
      out.push({ type: "error", key: this.elementKey(), reason: "malformed_json" });
      this.state = "done";
      this.aborted = true;
      this.buf = "";
      this.pos = 0;
      return;
    }

    // Keep only what's still needed.
    if (this.state === "capture") {
      this.buf = b.slice(this.capStart);
      this.pos = i - this.capStart;
      this.capStart = 0;
    } else if (this.state === "keystr") {
      this.buf = b.slice(this.keyStart);
      this.pos = i - this.keyStart;
      this.keyStart = 0;
    } else {
      this.buf = "";
      this.pos = 0;
    }
  }

  private startCapture(i: number): void {
    this.state = "capture";
    this.capStart = i;
    this.capDepth = 0;
    this.capInStr = false;
    const c = this.buf.charCodeAt(i);
    this.capPrimitive = c !== 123 && c !== 91 && c !== QUOTE;
  }

  /** Scan inside a value. Returns the next index to look at. */
  private scanCapture(b: string, i: number, out: ScanEvent[]): number {
    const n = b.length;
    while (i < n) {
      if (this.capInStr) {
        const q = findClosingQuote(b, i);
        if (q < 0) return n;
        this.capInStr = false;
        i = q + 1;
        if (this.capDepth === 0) return this.finishCapture(i, out);
        continue;
      }
      const c = b.charCodeAt(i);
      if (c === QUOTE) {
        this.capInStr = true;
        i++;
      } else if (c === 123 || c === 91) {
        this.capDepth++;
        i++;
      } else if (c === 125 || c === 93) {
        if (this.capDepth === 0) return this.finishCapture(i, out); // parent closes a primitive
        this.capDepth--;
        i++;
        if (this.capDepth === 0) return this.finishCapture(i, out);
      } else if (this.capDepth === 0 && this.capPrimitive && (c === 44 || WS(c))) {
        return this.finishCapture(i, out);
      } else i++;
    }
    return n;
  }

  private finishCapture(end: number, out: ScanEvent[]): number {
    const key = this.elementKey();
    if (end <= this.capStart) {
      // A closing bracket where a value should be ({"a":} or [}): skip it so
      // scanning always moves forward.
      out.push({ type: "error", key, reason: "malformed_json" });
      this.state = this.rootKind === "{" && !this.inKeyArray ? "key" : "elem";
      return this.capStart + 1;
    }
    const raw = this.buf.slice(this.capStart, end);
    try {
      out.push({ type: "value", key, value: JSON.parse(raw), inArray: this.rootKind === "[" || this.inKeyArray });
    } catch {
      out.push({ type: "error", key, reason: "malformed_json" });
    }
    this.state = this.rootKind === "{" && !this.inKeyArray ? "key" : "elem";
    return end;
  }
}

/** Index of the next unescaped quote at or after `from`, or -1. */
function findClosingQuote(b: string, from: number): number {
  let i = from;
  for (;;) {
    const q = b.indexOf('"', i);
    if (q < 0) return -1;
    let bs = 0;
    for (let k = q - 1; k >= 0 && b.charCodeAt(k) === BACKSLASH; k--) bs++;
    if (bs % 2 === 0) return q;
    i = q + 1;
  }
}
