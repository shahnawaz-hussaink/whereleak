import type { FewPointsStep } from "@whereleak/engine";
import type { Analysed, CleanChoice, Cleaned, Request, Response, Source, Stage } from "./protocol";

export type Progress = (stage: Stage, done: number, total: number) => void;

export class EngineError extends Error {
  constructor(
    message: string,
    readonly unknownFormat = false,
  ) {
    super(message);
  }
}

interface Pending {
  resolve: (v: never) => void;
  reject: (e: Error) => void;
  progress?: Progress;
}

type Distribute<T> = T extends unknown ? Omit<T, "id"> : never;

/** Talks to the engine worker. `reset()` stops any running job; the worker itself stays alive. */
export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = this.spawn();
  }

  analyse(source: Source, timeZone: string, progress?: Progress): Promise<Analysed> {
    return this.send({ type: "analyse", source, timeZone }, progress);
  }

  fewPoints(person: number): Promise<FewPointsStep[] | null> {
    return this.send({ type: "fewPoints", person });
  }

  clean(choice: CleanChoice, progress?: Progress): Promise<Cleaned> {
    return this.send({ type: "clean", choice }, progress);
  }

  /** Stop whatever is running (a new file was chosen, or Cancel was pressed). */
  reset(): void {
    for (const p of this.pending.values()) p.reject(new EngineError("cancelled"));
    this.pending.clear();
    this.worker.postMessage({ type: "cancel", id: this.nextId++ } satisfies Request);
  }

  private send<T>(req: Distribute<Request>, progress?: Progress): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject, progress });
      this.worker.postMessage({ ...req, id } as Request);
    });
  }

  private spawn(): Worker {
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module", name: "whereleak-engine" });
    w.onmessage = (e: MessageEvent<Response>) => {
      const m = e.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.type === "progress") return p.progress?.(m.stage, m.done, m.total);
      this.pending.delete(m.id);
      if (m.type === "error") p.reject(new EngineError(m.message, m.unknownFormat));
      else p.resolve(m.result as never);
    };
    w.onerror = (e) => {
      e.preventDefault();
      for (const p of this.pending.values()) p.reject(new EngineError(e.message || "The engine stopped unexpectedly."));
      this.pending.clear();
    };
    return w;
  }
}
