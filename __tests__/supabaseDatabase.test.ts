import { SupabaseDatabase } from '../apiUtils/database/SupabaseDatabase';

const mockOrder = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => ({ select: () => ({ order: mockOrder }) }) }),
}));

describe('SupabaseDatabase.listReleases', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_API_KEY = 'test-key';
  });

  it('returns the update id column', async () => {
    mockOrder.mockResolvedValue({
      data: [{ id: 'a', update_id: 'update-a' }],
      error: null,
    });

    const [release] = await new SupabaseDatabase().listReleases();

    expect(release.updateId).toBe('update-a');
  });
});
