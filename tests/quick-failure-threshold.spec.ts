import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Quick failure threshold (Bug #33)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('client remains ready after reconnect (not auth_failed)', async ({ browser }) => {
    const clientA = await createClientPage(browser, 'alice', 'room-qft');
    const clientB = await createClientPage(browser, 'bob', 'room-qft');

    // Verify A is ready
    const readyA = await clientA.page.evaluate(() => (window as any).__test.isReady());
    expect(readyA).toBe(true);

    // Reconnect A — should NOT trigger auth_failed
    await clientA.page.evaluate(async () => {
      await (window as any).__test.reconnect();
    });

    // Verify A is still ready after reconnect
    const readyAfter = await clientA.page.evaluate(() => (window as any).__test.isReady());
    expect(readyAfter).toBe(true);

    // Verify sync state is 'ready', not 'error' or 'disconnected'
    const syncState = await clientA.page.evaluate(() => (window as any).__test.getSyncState());
    expect(syncState).toBe('ready');

    // Add an item after reconnect, verify it syncs to B
    await addItems(clientA.page, ['post-reconnect-item']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    const synced = await waitForSync(clientB.page, 1);
    expect(synced).toBe(true);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
