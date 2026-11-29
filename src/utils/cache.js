/**
 * Small in-memory cache with per-entry TTL, LRU eviction and in-flight request
 * de-duplication (concurrent callers for the same key share one upstream call).
 */
export class TtlCache {
  #store = new Map();
  #pending = new Map();

  /**
   * @param {{ ttlMs: number, maxEntries?: number, now?: () => number }} options
   */
  constructor({ ttlMs, maxEntries = 500, now = Date.now }) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new RangeError('ttlMs must be a positive number');
    }
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
  }

  /** @param {string} key */
  get(key) {
    const entry = this.#store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.#store.delete(key);
      return undefined;
    }
    // Refresh recency for LRU ordering.
    this.#store.delete(key);
    this.#store.set(key, entry);
    return entry.value;
  }

  /** @param {string} key @param {unknown} value */
  set(key, value) {
    this.#store.delete(key);
    this.#store.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.#store.size > this.maxEntries) {
      this.#store.delete(this.#store.keys().next().value);
    }
  }

  /**
   * Return the cached value or load it once. Failed loads are not cached.
   * @template T
   * @param {string} key
   * @param {() => Promise<T>} loader
   * @returns {Promise<T>}
   */
  async getOrLoad(key, loader) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    if (this.#pending.has(key)) return this.#pending.get(key);

    const promise = (async () => {
      try {
        const value = await loader();
        this.set(key, value);
        return value;
      } finally {
        this.#pending.delete(key);
      }
    })();
    this.#pending.set(key, promise);
    return promise;
  }

  get size() {
    return this.#store.size;
  }
}
