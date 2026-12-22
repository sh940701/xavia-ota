/** Releases kept in memory. Every cache of per-release data is sized from this. */
export const releaseCacheSize = (): number => {
  const size = Number(process.env.ZIP_CACHE_MAX ?? 8);
  // A negative size would make the eviction loop spin forever.
  return size >= 1 ? size : 8;
};

/**
 * A Map that forgets its least recently used entry beyond `max()` entries.
 * Loads in progress are kept apart, so a load that fails never evicts a good entry.
 */
export class LruCache<V> {
  private entries = new Map<string, V>();
  private pending = new Map<string, Promise<V>>();

  constructor(private max: () => number) {}

  /** The cached value, or the result of `load`, shared by everyone asking meanwhile. */
  async getOrLoad(key: string, load: () => Promise<V>): Promise<V> {
    const value = this.get(key);
    if (value !== undefined) return value;

    let pending = this.pending.get(key);
    if (!pending) {
      pending = load()
        .then((loaded) => {
          this.set(key, loaded);
          return loaded;
        })
        .finally(() => this.pending.delete(key));
      this.pending.set(key, pending);
    }
    return pending;
  }

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }

  private set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.max()) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }

  clear(): void {
    this.entries.clear();
    this.pending.clear();
  }
}
