import { HashHelper } from './HashHelper';

// A release is identified by its stamp: the zip file name, YYYYMMDDHHmmss in UTC.
export class ReleaseHelper {
  static isStamp(value: string): boolean {
    return /^\d{14}$/.test(value);
  }

  // runtimeVersion comes from the client and becomes part of storage paths and cache keys.
  static isRuntimeVersion(value: string): boolean {
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
  }

  static stampFromBundlePath(updateBundlePath: string): string {
    const stamp =
      updateBundlePath
        .replace(/\.zip$/, '')
        .split('/')
        .pop() ?? '';
    if (!this.isStamp(stamp)) {
      throw new Error(`Invalid release path: ${updateBundlePath}`);
    }
    return stamp;
  }

  static createdAtFromStamp(stamp: string): string {
    return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(
      8,
      10
    )}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}.000Z`;
  }

  static updateHash(metadataJson: Buffer, stamp: string): string {
    const input = Buffer.concat([metadataJson, Buffer.from(`\n${stamp}`)]);
    return HashHelper.createHash(input, 'sha256', 'hex');
  }

  static updateId(metadataJson: Buffer, stamp: string): string {
    return HashHelper.convertSHA256HashToUUID(this.updateHash(metadataJson, stamp));
  }
}
