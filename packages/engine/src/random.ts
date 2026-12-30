/** A source of uniform numbers in [0, 1). */
export type Random = () => number;

/** Small, fast seeded generator. Use it for tests and reproducible demos only. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CryptoLike {
  getRandomValues<T extends Uint32Array>(a: T): T;
}

/**
 * Cryptographically strong randomness for cleaning, so a hole's offset
 * can't be predicted. Both browsers and Node expose `crypto` on globalThis.
 */
export function secureRandom(): Random {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!c?.getRandomValues) {
    throw new Error("No secure random source available; pass one in explicitly.");
  }
  const buf = new Uint32Array(64);
  let i = buf.length;
  return () => {
    if (i >= buf.length) {
      c.getRandomValues(buf);
      i = 0;
    }
    return buf[i++]! / 4294967296;
  };
}
