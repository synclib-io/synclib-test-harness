import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Pending acks cleanup (Bug #29)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('pendingAcks is empty after successful sync', async ({ browser }) => {
    const clientA = await createClientPage(browser, 'alice', 'room-acks');
    const clientB = await createClientPage(browser, 'bob', 'room-acks');

    // Add items and sync
    await addItems(clientA.page, ['item1', 'item2', 'item3']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Wait for B to receive all items
    const synced = await waitForSync(clientB.page, 3);
    expect(synced).toBe(true);

    // Verify pendingAcks is 0 on A after successful sync
    const pendingCount = await clientA.page.evaluate(
      () => (window as any).__test.getPendingAcksCount()
    );
    expect(pendingCount).toBe(0);

    // Verify no pending changes remain
    const pendingChanges = await clientA.page.evaluate(
      () => (window as any).__test.getPendingChangeCount()
    );
    expect(pendingChanges).toBe(0);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
