import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('sync_complete race condition (Bug #2)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('rapid successive syncs complete without hanging', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-race');

    // Add items and trigger sync rapidly — if the race exists,
    // one of these syncs will hang until timeout
    for (let i = 0; i < 5; i++) {
      await addItems(client.page, [`race-item-${i}`]);
      await client.page.evaluate(async () => {
        await (window as any).__test.triggerSync();
      });
    }

    // If we get here without timeout, the race is fixed.
    // Verify all items synced.
    const count = await client.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(count).toBe(5);

    // Second client should see all 5 items
    const clientB = await createClientPage(browser, 'bob', 'room-race');
    const synced = await waitForSync(clientB.page, 5);
    expect(synced).toBe(true);

    await client.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
    await clientB.context.close();
  });
});
