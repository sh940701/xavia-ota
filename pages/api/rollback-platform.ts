import { NextApiRequest, NextApiResponse } from 'next';

import { requireAdminApiAuth } from '../../apiUtils/helpers/AuthHelper';
import { RollbackRefused, rollBackPlatform } from '../../apiUtils/helpers/PlatformRollback';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';

// Rolls one platform back to an earlier release. The other platform keeps the bundle that is
// live. What is live, and the source's commit and message, are read here, not taken from the
// request. pages/api/rollback.ts moves both platforms.
export default async function rollbackPlatformHandler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!requireAdminApiAuth(req, res)) {
    return;
  }

  // The body is JSON, and the pattern tests alone would coerce an array to a string.
  const { runtimeVersion, release, platform } = req.body ?? {};
  if (
    typeof runtimeVersion !== 'string' ||
    !ReleaseHelper.isRuntimeVersion(runtimeVersion) ||
    typeof release !== 'string' ||
    !ReleaseHelper.isStamp(release) ||
    (platform !== 'ios' && platform !== 'android')
  ) {
    res.status(400).json({ error: 'Invalid runtimeVersion, release or platform' });
    return;
  }

  try {
    const newPath = await rollBackPlatform(runtimeVersion, release, platform);
    res.status(200).json({ success: true, newPath });
  } catch (error) {
    if (error instanceof RollbackRefused) {
      // Nothing was written.
      res.status(409).json({ error: error.message });
      return;
    }
    console.error('Platform rollback error:', error);
    res.status(500).json({ error: 'Rollback failed' });
  }
}
