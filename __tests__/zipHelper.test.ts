import AdmZip from 'adm-zip';

import { FileNotFoundInZipError, ZipHelper } from '../apiUtils/helpers/ZipHelper';

describe('ZipHelper', () => {
  describe('getFileFromZip', () => {
    it('throws FileNotFoundInZipError for an entry that is not in the zip', async () => {
      await expect(ZipHelper.getFileFromZip(new AdmZip(), 'missing')).rejects.toBeInstanceOf(
        FileNotFoundInZipError
      );
    });
  });
});
