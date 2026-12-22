/**
 * Paths of the release each runtime is served: its greatest stamp, as in the manifest.
 * Kept free of server imports, because the releases page runs it in the browser.
 */
export function activeReleasePaths(
  releases: { runtimeVersion: string; path: string }[]
): Set<string> {
  const latest = new Map<string, { stamp: string; path: string }>();
  for (const { runtimeVersion, path } of releases) {
    const stamp = /(?:^|\/)(\d{14})\.zip$/.exec(path)?.[1];
    if (stamp && !(latest.get(runtimeVersion)?.stamp! >= stamp)) {
      latest.set(runtimeVersion, { stamp, path });
    }
  }
  return new Set(Array.from(latest.values(), (release) => release.path));
}
