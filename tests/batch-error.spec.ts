import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Batch error handling — skip bad rows', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('sync continues despite corrupt row in local DB', async ({ browser }) => {
    // Client A adds 3 items
    const clientA = await createClientPage(browser, 'alice', 'room-batch');
    await addItems(clientA.page, ['batch-1', 'batch-2', 'batch-3']);

    // Trigger sync so items are on server
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await clientA.page.waitForTimeout(2000);

    // Client B connects, should get all 3
    const clientB = await createClientPage(browser, 'bob', 'room-batch');
    const syncedB = await waitForSync(clientB.page, 3);
    expect(syncedB).toBe(true);

    // Corrupt a row in B's DB (set document to invalid data)
    await clientB.page.evaluate(() => {
      const api = (window as any).__test;
      const items = api.getItems();
      if (items.length > 0) {
        // Write garbage into the document column for the first item
        try {
          api.execSql(
            `UPDATE items SET document = X'DEADBEEF' WHERE id = ?`,
            [items[0].id]
          );
        } catch (e) {
          console.log('[test] corrupt write error (may be expected): ' + e);
        }
      }
    });

    // Client A adds 2 more items
    await addItems(clientA.page, ['batch-4', 'batch-5']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await clientA.page.waitForTimeout(2000);

    // Client B syncs again — should get the 2 new items despite the corrupt row
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await clientB.page.waitForTimeout(3000);

    // B should have at least 4 items (the 2 uncorrupted originals + 2 new ones)
    // The corrupt row might or might not count depending on how it's handled
    const countB = await clientB.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(countB).toBeGreaterThanOrEqual(4);

    // Cleanup
    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
