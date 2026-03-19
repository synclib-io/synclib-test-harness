import { test, expect } from '@playwright/test';
import { createClientPage, waitForSync, resetServer } from './helpers';

test.describe('Message serialization — rapid writes', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('rapid fire-and-forget writes all arrive at second client', async ({ browser }) => {
    const clientA = await createClientPage(browser, 'alice', 'room-rapid');
    const clientB = await createClientPage(browser, 'bob', 'room-rapid');

    // A rapidly adds 10 items without waiting between each
    await clientA.page.evaluate(async () => {
      const api = (window as any).__test;
      for (let i = 0; i < 10; i++) {
        await api.addItem(`rapid-item-${i}`);
      }
    });

    // Wait for all 10 to arrive at B
    const synced = await waitForSync(clientB.page, 10, 20000);
    expect(synced).toBe(true);

    // Verify exact count
    const countB = await clientB.page.evaluate(
      () => (window as any).__test.getItemCount()
    );
    expect(countB).toBe(10);

    // Cleanup
    await clientA.page.evaluate(() => (window as any).__test.disconnect());
    await clientB.page.evaluate(() => (window as any).__test.disconnect());
    await clientA.context.close();
    await clientB.context.close();
  });
});
