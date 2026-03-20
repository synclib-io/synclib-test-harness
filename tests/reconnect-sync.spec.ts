import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Sync after reconnection (Bug #7)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('client auto-syncs after reconnect and receives new items', async ({ browser }) => {
    // Client A and B both connect to the same room
    const clientA = await createClientPage(browser, 'alice', 'room-reconn');
    const clientB = await createClientPage(browser, 'bob', 'room-reconn');

    // A adds an item, both should see it
    await addItems(clientA.page, ['item-before-disconnect']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    const syncedB = await waitForSync(clientB.page, 1);
    expect(syncedB).toBe(true);

    // A disconnects (WebSocket only — keeps DB)
    await clientA.page.evaluate(async () => {
      await (window as any).__test.reconnect();
    });

    // Wait briefly — reconnect() already waits for ready, but give server a moment
    await clientA.page.waitForTimeout(1000);

    // B adds an item while A was disconnecting/reconnecting
    await addItems(clientB.page, ['item-while-offline']);
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // A should auto-sync on reconnect and receive B's new item
    // The fix chains syncUnified() after joinChannels() on reconnect
    const syncedA = await waitForSync(clientA.page, 2, 15000);
    expect(syncedA).toBe(true);

    // Verify both clients have 2 items
    const countA = await clientA.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    const countB = await clientB.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(countA).toBe(2);
    expect(countB).toBe(2);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
