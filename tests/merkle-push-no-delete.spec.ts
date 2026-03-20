import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Merkle push does not auto-delete (Bug #10)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('items are not unexpectedly deleted after multiple sync cycles', async ({ browser }) => {
    const clientA = await createClientPage(browser, 'alice', 'room-mpnd');
    const clientB = await createClientPage(browser, 'bob', 'room-mpnd');

    // Both clients add items
    await addItems(clientA.page, ['item-a1', 'item-a2']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    const syncedB = await waitForSync(clientB.page, 2);
    expect(syncedB).toBe(true);

    await addItems(clientB.page, ['item-b1']);
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    const syncedA = await waitForSync(clientA.page, 3);
    expect(syncedA).toBe(true);

    // Run multiple sync cycles — should not lose any items
    for (let i = 0; i < 3; i++) {
      await clientA.page.evaluate(async () => {
        await (window as any).__test.triggerSync();
      });
      await clientB.page.evaluate(async () => {
        await (window as any).__test.triggerSync();
      });
      await clientA.page.waitForTimeout(500);
    }

    const countA = await clientA.page.evaluate(() => (window as any).__test.getItemCount());
    const countB = await clientB.page.evaluate(() => (window as any).__test.getItemCount());
    expect(countA).toBe(3);
    expect(countB).toBe(3);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
