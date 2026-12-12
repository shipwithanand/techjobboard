// A small polite request queue: at most `concurrency` requests at a time, `gapMs` apart,
// with 429/5xx retried after Retry-After or a growing pause. One queue per hiring system.
import { AtsError, UA } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function politeQueue(opts: { concurrency: number; gapMs: number; retryBaseMs: number; tries?: number }) {
  let active = 0;
  let nextStart = 0;
  const waiting: (() => void)[] = [];
  const tries = opts.tries ?? 3;

  async function slot<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= opts.concurrency) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      const wait = nextStart - Date.now();
      nextStart = Math.max(nextStart, Date.now()) + opts.gapMs;
      if (wait > 0) await sleep(wait);
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  /** GET a URL as JSON (or text with `asText`), retrying 429/5xx and network errors. */
  async function get(url: string, asText = false, accept = "application/json"): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const res = await slot(async () => {
        try {
          return await fetch(url, { headers: { "user-agent": UA, accept }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
        } catch (e) {
          return e as Error;
        }
      });
      if (res instanceof Error) {
        if (attempt < tries - 1) {
          await sleep(opts.retryBaseMs * (attempt + 1));
          continue;
        }
        throw new AtsError(`fetch failed: ${res.message}`, null);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < tries - 1) {
        const after = Number(res.headers.get("retry-after"));
        await sleep(after > 0 && after < 600 ? after * 1000 : opts.retryBaseMs * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${new URL(url).host}`, res.status);
      if (asText) return await res.text();
      try {
        return await res.json();
      } catch {
        throw new AtsError("response was not JSON", res.status);
      }
    }
  }

  return { get };
}
