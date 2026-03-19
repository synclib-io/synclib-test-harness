import { test, expect } from '@playwright/test';
import { createClientPage, resetServer } from './helpers';

test.describe('Migration transactions — schema setup', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('items table exists after first connection (migration ran)', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-migrate');

    // Check that the items table was created by the schema manager
    const tables = await client.page.evaluate(() => {
      return (window as any).__test.execSql(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='items'`,
        []
      );
    });
    expect(tables.length).toBe(1);
    expect(tables[0].name).toBe('items');

    // Verify the synclib internal schema version is set
    const versionRows = await client.page.evaluate(() => {
      try {
        return (window as any).__test.execSql(
          `SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%synclib%'`,
          []
        );
      } catch {
        return [];
      }
    });
    // There should be at least one synclib internal table
    expect(versionRows.length).toBeGreaterThan(0);

    // Verify we can actually write and read data (full round-trip)
    await client.page.evaluate(async () => {
      await (window as any).__test.addItem('migration-test');
    });

    const count = await client.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(count).toBe(1);

    // Cleanup
    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });
});
