import { test, expect } from '@playwright/test';
import { createClientPage, createClientPageWithOptions, addItems, waitForSync, resetServer } from './helpers';

test.describe('Server-authoritative row_hash round-trip', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('pushed items receive row_hash from server ACK', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-hash');

    // Add items and sync
    await addItems(client.page, ['hash-item-1', 'hash-item-2', 'hash-item-3']);
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await client.page.waitForTimeout(2000);

    // All items should have server-computed row_hash (64-char hex)
    const stats = await client.page.evaluate(() =>
      (window as any).__test.getRowHashStats()
    );
    expect(stats.total).toBe(3);
    expect(stats.withHash).toBe(3);
    expect(stats.withoutHash).toBe(0);
    expect(stats.sentinel).toBe(0);

    // Verify each hash is a valid 64-char hex string
    const hashes = await client.page.evaluate(() =>
      (window as any).__test.getRowHashes()
    );
    for (const row of hashes) {
      expect(row.row_hash).toMatch(/^[0-9a-f]{64}$/);
    }

    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });

  test('pulled items from another client have row_hash', async ({ browser }) => {
    // Alice adds items
    const alice = await createClientPage(browser, 'alice', 'room-hash2');
    await addItems(alice.page, ['pull-item-1', 'pull-item-2']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(2000);

    // Bob connects and pulls
    const bob = await createClientPage(browser, 'bob', 'room-hash2');
    const synced = await waitForSync(bob.page, 2);
    expect(synced).toBe(true);

    // Bob's pulled items should have server-computed row_hash
    const stats = await bob.page.evaluate(() =>
      (window as any).__test.getRowHashStats()
    );
    expect(stats.total).toBe(2);
    expect(stats.withHash).toBe(2);
    expect(stats.sentinel).toBe(0);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('merkle verification passes after sync (no spurious mismatches)', async ({ browser }) => {
    // Use short merkle verify interval
    const client = await createClientPageWithOptions(browser, 'alice', 'room-hash3', {
      merkleVerifyInterval: 3000,
    });

    // Add items and sync
    await addItems(client.page, ['merkle-1', 'merkle-2', 'merkle-3', 'merkle-4', 'merkle-5']);
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await client.page.waitForTimeout(2000);

    // Verify all items have row_hash
    const stats = await client.page.evaluate(() =>
      (window as any).__test.getRowHashStats()
    );
    expect(stats.withHash).toBe(5);
    expect(stats.sentinel).toBe(0);

    // Wait for merkle verification to run (interval is 3s)
    await client.page.waitForTimeout(5000);

    // Check console logs for merkle results — should have no mismatches
    const logs = await client.page.evaluate(() =>
      (window as any).__test.getConsoleLogs()
    );
    const merkleLogs = logs.filter((l: string) => l.includes('merkle') || l.includes('Merkle'));

    // If merkle ran, it should not have found mismatches
    // (We can't guarantee it ran in this window, but if it did, no mismatches)
    const mismatchLogs = merkleLogs.filter((l: string) =>
      l.includes('mismatch') && !l.includes('mismatches=false') && !l.includes('hadMismatches=false')
    );
    expect(mismatchLogs).toHaveLength(0);

    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });

  test('no null row_hash values after full sync cycle', async ({ browser }) => {
    // Alice adds items
    const alice = await createClientPage(browser, 'alice', 'room-hash4');
    await addItems(alice.page, ['null-check-1', 'null-check-2']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(2000);

    // Bob joins, syncs, adds more items, syncs again
    const bob = await createClientPage(browser, 'bob', 'room-hash4');
    await waitForSync(bob.page, 2);
    await addItems(bob.page, ['null-check-3']);
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.waitForTimeout(2000);

    // Alice syncs to get Bob's item
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Both should have 3 items, all with hashes, no nulls
    for (const [name, page] of [['alice', alice.page], ['bob', bob.page]] as const) {
      const stats = await page.evaluate(() =>
        (window as any).__test.getRowHashStats()
      );
      expect(stats.total, `${name} total`).toBe(3);
      expect(stats.withHash, `${name} withHash`).toBe(3);
      expect(stats.withoutHash, `${name} withoutHash`).toBe(0);
      expect(stats.sentinel, `${name} sentinel`).toBe(0);
    }

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('updated items get new row_hash from server', async ({ browser }) => {
    const client = await createClientPage(browser, 'alice', 'room-hash5');

    // Add an item and sync
    const ids = await addItems(client.page, ['will-update']);
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await client.page.waitForTimeout(2000);

    // Get the initial hash
    const hashBefore = await client.page.evaluate(() => {
      const rows = (window as any).__test.getRowHashes();
      return rows[0]?.row_hash;
    });
    expect(hashBefore).toMatch(/^[0-9a-f]{64}$/);

    // Update the item
    await client.page.evaluate(
      async (id) => {
        await (window as any).__test.updateItem(id, 'updated-name');
      },
      ids[0]
    );
    await client.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await client.page.waitForTimeout(2000);

    // Hash should have changed
    const hashAfter = await client.page.evaluate(() => {
      const rows = (window as any).__test.getRowHashes();
      return rows[0]?.row_hash;
    });
    expect(hashAfter).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAfter).not.toBe(hashBefore);

    await client.page.evaluate(() => (window as any).__test.disconnect());
    await client.context.close();
  });
});
