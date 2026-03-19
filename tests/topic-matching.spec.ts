import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('Topic matching — exact vs substring', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('items in room-1 do NOT leak to room-12', async ({ browser }) => {
    // ClientA in room-1
    const clientA = await createClientPage(browser, 'alice', 'room-1');
    // ClientB in room-12 (similar prefix — the bug was substring matching)
    const clientB = await createClientPage(browser, 'bob', 'room-12');

    // A adds an item
    await addItems(clientA.page, ['item-from-room-1']);

    // Wait a bit for any potential (incorrect) sync to propagate
    await clientA.page.waitForTimeout(3000);

    // B should NOT have received it
    const countB = await clientB.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(countB).toBe(0);

    // Now create ClientC in room-1 — should see A's item
    const clientC = await createClientPage(browser, 'charlie', 'room-1');
    const synced = await waitForSync(clientC.page, 1);
    expect(synced).toBe(true);

    const countC = await clientC.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(countC).toBe(1);

    // Cleanup
    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientC.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
    await clientC.context.close();
  });
});
