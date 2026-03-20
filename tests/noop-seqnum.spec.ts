import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('No-op update seqnum (Bug #16)', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('no-op update does not cause extra pull on other client', async ({ browser }) => {
    // Client A adds an item
    const clientA = await createClientPage(browser, 'alice', 'room-noop');
    const ids = await addItems(clientA.page, ['original-name']);
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Client B connects and sees the item
    const clientB = await createClientPage(browser, 'bob', 'room-noop');
    const countB = await clientB.page.evaluate(() => (window as any).__test.getItemCount());
    expect(countB).toBe(1);

    // Clear B's console logs before the no-op update
    await clientB.page.evaluate(() => {
      (window as any).__test.getConsoleLogs().length = 0;
    });

    // A updates the item with the same name (no-op)
    await clientA.page.evaluate(
      async ({ id, name }) => {
        await (window as any).__test.updateItem(id, name);
      },
      { id: ids[0], name: 'original-name' }
    );
    await clientA.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Give B time to sync
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    // Check B's logs — the second sync should pull 0 rows
    // (because the server didn't bump seqnum for the no-op update)
    const logs = await clientB.page.evaluate(() => (window as any).__test.getConsoleLogs());
    const syncCompleteLogs = logs.filter((l: string) => l.includes('sync complete'));

    // At least one sync complete should show pulled=0
    const hasPulledZero = syncCompleteLogs.some((l: string) => l.includes('pulled=0'));
    expect(hasPulledZero).toBe(true);

    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
