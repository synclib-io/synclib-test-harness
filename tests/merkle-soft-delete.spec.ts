import { test, expect } from '@playwright/test';
import { createClientPageWithOptions, addItems, waitForSync, resetServer } from './helpers';

test.describe('Merkle soft-delete consistency (Bug #17)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('deleted items sync correctly and merkle stays stable', async ({ browser }) => {
    // Use short merkle verify interval to test stability
    const clientA = await createClientPageWithOptions(browser, 'alice', 'room-msd', {
      merkleVerifyInterval: 5000,
    });
    const clientB = await createClientPageWithOptions(browser, 'bob', 'room-msd', {
      merkleVerifyInterval: 5000,
    });

    // A adds 2 items
    const ids = await addItems(clientA.page, ['keep-me', 'delete-me']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // B sees 2 items
    const syncedB = await waitForSync(clientB.page, 2);
    expect(syncedB).toBe(true);

    // A deletes one item
    await clientA.page.evaluate(
      async (id) => {
        await (window as any).__test.deleteItem(id);
      },
      ids[1]
    );
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // B syncs and should see 1 item
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    // Wait a moment for the delete to propagate
    await clientB.page.waitForTimeout(2000);
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    const countB = await clientB.page.evaluate(() => (window as any).__test.getItemCount());
    expect(countB).toBe(1);

    const countA = await clientA.page.evaluate(() => (window as any).__test.getItemCount());
    expect(countA).toBe(1);

    // Wait for merkle verify interval to pass — should not cause spurious repairs
    await clientA.page.waitForTimeout(6000);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Counts should remain stable
    const finalA = await clientA.page.evaluate(() => (window as any).__test.getItemCount());
    const finalB = await clientB.page.evaluate(() => (window as any).__test.getItemCount());
    expect(finalA).toBe(1);
    expect(finalB).toBe(1);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
