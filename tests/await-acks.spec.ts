import { test, expect } from '@playwright/test';
import { createClientPage, addItems, resetServer } from './helpers';

test.describe('Await acks — pending changes cleared after sync', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('pending change count drops to 0 after successful sync', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-ack');

    // Add a few items
    await addItems(client.page, ['ack-item-1', 'ack-item-2', 'ack-item-3']);

    // Trigger a sync and wait for it to complete
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Give the sync cycle time to process acks
    await client.page.waitForTimeout(2000);

    // Check that pending changes are cleared
    const pendingCount = await client.page.evaluate(
      () => (window as any).__test.getPendingChangeCount()
    );
    expect(pendingCount).toBe(0);

    // Cleanup
    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });
});
