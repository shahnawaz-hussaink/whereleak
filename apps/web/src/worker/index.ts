/**
 * The Worker entry (wrangler.jsonc "main"). Only /tiles/* is routed here
 * (assets.run_worker_first); anything else that arrives goes back to the
 * static site. No logging: nothing here writes to the console.
 */
import { failure, serveTile, type TileBucket } from "./tiles";

interface Env {
  TILES: TileBucket;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return (await serveTile(request, env.TILES)) ?? (await env.ASSETS.fetch(request));
    } catch {
      return failure();
    }
  },
};
