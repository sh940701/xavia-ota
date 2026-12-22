import { activeReleasePaths } from '../apiUtils/helpers/activeReleases';

const release = (runtimeVersion: string, name: string) => ({
  runtimeVersion,
  path: `updates/${runtimeVersion}/${name}`,
});

describe('activeReleasePaths', () => {
  it('marks the latest stamp of every runtime, whatever the order', () => {
    const paths = activeReleasePaths([
      release('1.0.0', '20261222061033.zip'),
      release('2.0.0', '20261201000000.zip'),
      release('1.0.0', '20261222071033.zip'),
      release('2.0.0', '20261101000000.zip'),
    ]);

    expect(Array.from(paths).sort()).toEqual([
      'updates/1.0.0/20261222071033.zip',
      'updates/2.0.0/20261201000000.zip',
    ]);
  });

  it('ignores files the manifest would not serve', () => {
    const paths = activeReleasePaths([
      release('1.0.0', 'backup.zip'),
      release('1.0.0', '20261222071033.zip.bak'),
      release('1.0.0', '20261222051033.zip'),
    ]);

    expect(Array.from(paths)).toEqual(['updates/1.0.0/20261222051033.zip']);
  });
});
