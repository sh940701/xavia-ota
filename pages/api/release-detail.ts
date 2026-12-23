import { NextApiRequest, NextApiResponse } from 'next';

import { requireAdminApiAuth } from '../../apiUtils/helpers/AuthHelper';
import { getReleaseDetail } from '../../apiUtils/helpers/ReleaseDetail';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';

// What is inside one release zip, for the dashboard. Read on demand, one release at a time.
export default async function releaseDetailHandler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!requireAdminApiAuth(req, res)) {
    return;
  }

  const { runtimeVersion, release } = req.query;
  // Both become part of a storage path.
  if (
    typeof runtimeVersion !== 'string' ||
    !ReleaseHelper.isRuntimeVersion(runtimeVersion) ||
    typeof release !== 'string' ||
    !ReleaseHelper.isStamp(release)
  ) {
    res.status(400).json({ error: 'Invalid runtimeVersion or release' });
    return;
  }

  try {
    const detail = await getReleaseDetail(runtimeVersion, release);
    if (!detail) {
      res.status(404).json({ error: 'Release not found' });
      return;
    }
    res.status(200).json(detail);
  } catch (error) {
    console.error('Failed to read release detail:', error);
    res.status(500).json({ error: 'Failed to read release detail' });
  }
}
