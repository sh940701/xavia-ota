import { Storage } from '@google-cloud/storage';

import { StorageInterface } from './StorageInterface';
import { withDeadline } from '../helpers/withDeadline';

// Per HTTP attempt. Without it the library sets no limit at all (@google-cloud/storage 7.15.2,
// build/cjs/src/nodejs-common/service.js:136 overwrites the 60 s default with undefined).
// What it covers (node-fetch 2.7.0 lib/index.js:1491 and :384):
// - the wait for response headers: listing, exists, copy and download;
// - separately, reading a buffered body (listing, exists, copy);
// - not a download's streamed body, so a slow large download is never cut by it;
// - not uploads: save() is resumable and gets no timeout (build/cjs/src/file.js:3213-3250).
// Timed out reads are tried 4 times with 2, 4 and 8 s (+ under 1 s each) between, so a silent
// listing rejects after about 137 s. A copy is not retried.
const REQUEST_TIMEOUT_MS = 30_000;

// A download that stalls after its headers is outside the timeout above, and every request for that
// zip shares it. 300 s is 170 KB/s for a 51 MB release.
const DOWNLOAD_DEADLINE_MS = 300_000;

export class GCSStorage implements StorageInterface {
  private storage;
  private bucketName;

  constructor() {
    if (!process.env.GCP_BUCKET_NAME) {
      throw new Error('GCS bucket name not configured');
    }

    this.storage = new Storage({ timeout: REQUEST_TIMEOUT_MS });
    this.bucketName = process.env.GCP_BUCKET_NAME;
  }

  async copyFile(sourcePath: string, destinationPath: string): Promise<void> {
    console.log('Copying file from', sourcePath, 'to', destinationPath);

    const copyDestination = this.storage.bucket(this.bucketName).file(destinationPath);
    await this.storage.bucket(this.bucketName).file(sourcePath).copy(copyDestination);
    console.log(
      `gs://${this.bucketName}/${sourcePath} copied to gs://${this.bucketName}/${destinationPath}`
    );
  }

  async listDirectories(directory: string): Promise<string[]> {
    // GCS returns file names as fully qualified paths
    const [files] = await this.storage.bucket(this.bucketName).getFiles({
      prefix: directory,
      delimiter: directory.charAt(directory.length - 1) === '/' ? '' : '/',
    });

    // remove directory path from the file name in result
    //only return the first folder name in resulting path
    const innerFolders = files.map((file: any) => {
      return file.name
        .replace(directory, '')
        .replace(/^\/+|\/+$/g, '')
        .split('/')[0];
    });

    return innerFolders.filter((value, index, array) => array.indexOf(value) === index);
  }

  async uploadFile(path: string, file: Buffer): Promise<string> {
    const fileObject = this.storage.bucket(this.bucketName).file(path);
    await fileObject.save(file);
    console.log(`gs://${this.bucketName}/${path} uploaded`);
    return path;
  }

  async downloadFile(path: string): Promise<Buffer> {
    const [file] = await withDeadline(
      this.storage.bucket(this.bucketName).file(path).download(),
      DOWNLOAD_DEADLINE_MS,
      'GCS download'
    );
    return file;
  }

  async fileExists(path: string): Promise<boolean> {
    const [files] = await this.storage.bucket(this.bucketName).getFiles({
      prefix: path,
    });

    const pathParts = path.split('/');
    const requestedFile = pathParts[pathParts.length - 1];

    return files.some((file: any) => file.name.includes(requestedFile));
  }

  async listFiles(directory: string): Promise<
    {
      name: string;
      updated_at: string;
      created_at: string;
      metadata: { size: number; mimetype: string };
    }[]
  > {
    // GCS returns file names as fully qualified paths
    // The trailing slash keeps `updates/2.9.1` from also matching `updates/2.9.10/`.
    const [files] = await this.storage.bucket(this.bucketName).getFiles({
      prefix: directory.endsWith('/') ? directory : `${directory}/`,
    });

    return files.map((file: any) => ({
      // remove directory path from the file name in result
      name: file.name.split('/').pop(),
      updated_at: file.metadata.updated,
      created_at: file.metadata.timeCreated,
      metadata: {
        size: file.metadata.size,
        mimetype: file.metadata.contentType,
      },
    }));
  }
}
