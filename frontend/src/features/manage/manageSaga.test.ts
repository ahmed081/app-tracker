import { runSaga } from 'redux-saga';
import { describe, expect, it, vi } from 'vitest';
import { writeApi } from '@/api/resources';
import { remoteActions } from '@/features/remote/remoteSlice';
import { manageActions } from './manageSlice';
import { onMutation } from './manageSaga';

describe('saving', () => {
  it('a follow refreshes the watchlist, the follow buttons and the alert count', async () => {
    vi.spyOn(writeApi, 'follow').mockResolvedValue({ id: 1 } as never);
    const dispatched: unknown[] = [];
    await runSaga({ dispatch: (a) => dispatched.push(a) }, onMutation,
      manageActions.mutationRequested({ op: 'follow', id: 'f', params: { kind: 'APP', storeAppId: '1' } })).toPromise();
    const invalidated = dispatched.find((a) => remoteActions.invalidated.match(a as never)) as ReturnType<typeof remoteActions.invalidated>;
    expect(invalidated.payload.resources).toEqual(expect.arrayContaining(['watchlist', 'watchStatus', 'alertCount', 'alerts']));
  });

  it('marking alerts as seen refreshes the bell and the list', async () => {
    vi.spyOn(writeApi, 'markAlertsSeen').mockResolvedValue({ store: 'apple', unread: 0, seenAt: null });
    const dispatched: unknown[] = [];
    await runSaga({ dispatch: (a) => dispatched.push(a) }, onMutation,
      manageActions.mutationRequested({ op: 'markAlertsSeen', id: 'm', params: { store: 'apple' } })).toPromise();
    const invalidated = dispatched.find((a) => remoteActions.invalidated.match(a as never)) as ReturnType<typeof remoteActions.invalidated>;
    expect(invalidated.payload.resources).toEqual(['alerts', 'alertCount']);
  });
});
