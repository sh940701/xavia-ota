import { withDeadline } from '../apiUtils/helpers/withDeadline';

describe('withDeadline', () => {
  beforeEach(() => {
    jest.useFakeTimers('modern');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['resolves', Promise.resolve('value')],
    ['rejects', Promise.reject(new Error('refused'))],
  ])('clears its timer when the promise %s first', async (_name, promise) => {
    await withDeadline(promise, 2000, 'Read').catch(() => {});
    expect(jest.getTimerCount()).toBe(0);
  });
});
