/** Releases kept in memory. Every cache of per-release data is sized from this. */
export const releaseCacheSize = (): number => {
  const size = Number(process.env.ZIP_CACHE_MAX ?? 8);
  // A negative size would make the eviction loop spin forever.
  return size >= 1 ? size : 8;
};

/** A Map that forgets its least recently used entry beyond `max()` entries. */
export class LruCache<V> {
  private entries = new Map<string, V>();

  constructor(private max: () => number) {}

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.max()) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}
