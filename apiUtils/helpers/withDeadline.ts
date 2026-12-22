/** How long a device waits for the database, or for a storage listing, before we give up on it. */
export const DEADLINE_MS = 2000;

/** `promise`, or a rejection after `ms`. The abandoned promise may still settle later, unheard. */
export function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
