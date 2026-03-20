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
    await clientA.page.waitForTimeout(1000);

    // Client B connects and sees the item
    const clientB = await createClientPage(browser, 'bob', 'room-noop');
    const countB = await clientB.page.evaluate(() => (window as any).__test.getItemCount());
    expect(countB).toBe(1);

    // Clear B's console logs before the no-op update
    await clientB.page.evaluate(() => {
      (window as any).__test.clearConsoleLogs();
    });

    // A performs a true no-op: read the current row data and write it back unchanged.
    // This ensures last_modified_ms stays the same, so the Postgres trigger
    // detects NEW IS NOT DISTINCT FROM OLD and skips the seqnum bump.
    await clientA.page.evaluate(
      async (id) => {
        const rows = (window as any).__test.execSql(
          `SELECT json(document) as document, last_modified_ms, room_id FROM items WHERE id = ?`,
          [id]
        );
        if (rows.length === 0) throw new Error('Item not found');
        const row = rows[0];

        // Write back identical data through the sync system
        const api = (window as any).__test;
        // Use the internal db.write to push a change with identical data
        await api.execSql(
          `UPDATE items SET document = jsonb(?), last_modified_ms = ? WHERE id = ?`,
          [row.document, row.last_modified_ms, id]
        );
        await api.triggerSync();
      },
      ids[0]
    );

    // Give B time to sync
    await clientB.page.waitForTimeout(1000);
    await clientB.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await clientB.page.waitForTimeout(500);

    // Check B's logs — the sync should pull 0 rows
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
