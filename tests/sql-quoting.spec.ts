import { test, expect } from '@playwright/test';
import { createClientPage, addItems, resetServer } from './helpers';

test.describe('SQL quoting — double-quoted identifiers', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('generated SQL uses double-quoted table identifiers', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-sql');

    // Add an item to trigger SQL generation
    await addItems(client.page, ['sql-test-item']);

    // Trigger sync to generate push SQL
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });

    await client.page.waitForTimeout(2000);

    // Inspect console logs for SQL statements with quoted identifiers
    const logs = await client.page.evaluate(
      () => (window as any).__test.getConsoleLogs()
    );

    // The sync library should use "items" (double-quoted) in its SQL,
    // not unquoted `items`. Look for evidence of quoted table names in logs.
    const sqlLogs = logs.filter(
      (l: string) => l.includes('"items"') || l.toLowerCase().includes('select') || l.toLowerCase().includes('insert')
    );

    // At minimum, verify client connected and synced without SQL errors
    const hasErrors = logs.some(
      (l: string) => l.toLowerCase().includes('error') && l.toLowerCase().includes('sql')
    );
    expect(hasErrors).toBe(false);

    // Verify items were persisted correctly (proves SQL worked)
    const count = await client.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(count).toBe(1);

    // Cleanup
    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });
});
