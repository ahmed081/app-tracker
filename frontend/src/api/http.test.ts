import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAdminKey } from './http';
import { writeApi } from './resources';

/** The paths the backend protects (WebConfig): writes there must carry the key. */
const PROTECTED_WRITES: [string, () => Promise<unknown>][] = [
  ['/api/play/extras', () => writeApi.savePlayExtras({ hourlyBudget: 100 } as never)],
  ['/api/alerts/seen', () => writeApi.markAlertsSeen({ store: 'apple' })],
  ['/api/watch', () => writeApi.follow({ kind: 'CHART', chartKey: 'ph/7006/top-free' })],
];

describe('admin key', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setAdminKey('');
  });

  it.each(PROTECTED_WRITES)('is sent on writes to %s', async (path, write) => {
    setAdminKey('secret');
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    await write();
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toContain(path);
    expect(new Headers(init?.headers).get('X-Admin-Key')).toBe('secret');
  });
});
