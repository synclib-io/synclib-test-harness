import { test, expect } from '@playwright/test';
import { createClientPage, addItems, waitForSync, resetServer } from './helpers';

test.describe('General sync', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('alice creates items, bob joins and sees them', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-1');

    // Alice adds 3 items
    await addItems(alice.page, ['apple', 'banana', 'cherry']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob joins and should see all 3 items
    const bob = await createClientPage(browser, 'bob', 'room-general-1');
    const synced = await waitForSync(bob.page, 3);
    expect(synced).toBe(true);

    const bobItems = await bob.page.evaluate(() => (window as any).__test.getItems());
    expect(bobItems).toHaveLength(3);
    const names = bobItems.map((i: any) => JSON.parse(i.document).name).sort();
    expect(names).toEqual(['apple', 'banana', 'cherry']);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('bob deletes an item, alice sees the deletion', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-2');

    // Alice creates 3 items and syncs
    const ids = await addItems(alice.page, ['item-a', 'item-b', 'item-c']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob joins and sees 3
    const bob = await createClientPage(browser, 'bob', 'room-general-2');
    const synced = await waitForSync(bob.page, 3);
    expect(synced).toBe(true);

    // Bob deletes item-b
    await bob.page.evaluate(async (id) => {
      await (window as any).__test.deleteItem(id);
      await (window as any).__test.triggerSync();
    }, ids[1]);
    await bob.page.waitForTimeout(1000);

    // Alice syncs and should now have 2 items
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    const aliceCount = await alice.page.evaluate(() => (window as any).__test.getItemCount());
    expect(aliceCount).toBe(2);

    const aliceItems = await alice.page.evaluate(() => (window as any).__test.getItems());
    const names = aliceItems.map((i: any) => JSON.parse(i.document).name).sort();
    expect(names).toEqual(['item-a', 'item-c']);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('alice updates an item, bob sees the updated value', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-3');

    const ids = await addItems(alice.page, ['old-name']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob joins and sees the item
    const bob = await createClientPage(browser, 'bob', 'room-general-3');
    const synced = await waitForSync(bob.page, 1);
    expect(synced).toBe(true);

    // Alice updates the item
    await alice.page.evaluate(async (id) => {
      await (window as any).__test.updateItem(id, 'new-name');
      await (window as any).__test.triggerSync();
    }, ids[0]);
    await alice.page.waitForTimeout(1000);

    // Bob syncs and should see the updated name
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.waitForTimeout(1000);

    const bobItems = await bob.page.evaluate(() => (window as any).__test.getItems());
    expect(bobItems).toHaveLength(1);
    expect(JSON.parse(bobItems[0].document).name).toBe('new-name');

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('both clients add items concurrently, both see all items', async ({ browser }) => {
    // Alice and Bob both connect
    const alice = await createClientPage(browser, 'alice', 'room-general-4');
    const bob = await createClientPage(browser, 'bob', 'room-general-4');

    // Both add items
    await addItems(alice.page, ['alice-item-1', 'alice-item-2']);
    await addItems(bob.page, ['bob-item-1', 'bob-item-2']);

    // Both sync
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(2000);
    await bob.page.waitForTimeout(1000);

    // Sync again to ensure all items propagated
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Both should see 4 items
    const aliceCount = await alice.page.evaluate(() => (window as any).__test.getItemCount());
    const bobCount = await bob.page.evaluate(() => (window as any).__test.getItemCount());
    expect(aliceCount).toBe(4);
    expect(bobCount).toBe(4);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('items are scoped to their room', async ({ browser }) => {
    // Alice in room-a adds items
    const alice = await createClientPage(browser, 'alice', 'room-scoped-a');
    await addItems(alice.page, ['room-a-item']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob in room-b should see 0 items
    const bob = await createClientPage(browser, 'bob', 'room-scoped-b');
    await bob.page.waitForTimeout(1000);
    const bobCount = await bob.page.evaluate(() => (window as any).__test.getItemCount());
    expect(bobCount).toBe(0);

    // Carol in room-a should see 1 item
    const carol = await createClientPage(browser, 'carol', 'room-scoped-a');
    const synced = await waitForSync(carol.page, 1);
    expect(synced).toBe(true);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await carol.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
    await carol.context.close();
  });

  test('reconnect preserves data and syncs new items', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-5');

    // Alice adds items, syncs, then disconnects
    await addItems(alice.page, ['before-disconnect']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob adds items while alice is away
    const bob = await createClientPage(browser, 'bob', 'room-general-5');
    await waitForSync(bob.page, 1);
    await addItems(bob.page, ['while-away']);
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.waitForTimeout(1000);

    // Alice reconnects and should pick up Bob's item
    await alice.page.evaluate(async () => {
      await (window as any).__test.reconnect();
    });
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    const aliceCount = await alice.page.evaluate(() => (window as any).__test.getItemCount());
    expect(aliceCount).toBe(2);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('delete then re-add with same name works correctly', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-6');
    const bob = await createClientPage(browser, 'bob', 'room-general-6');

    // Alice adds an item
    const ids = await addItems(alice.page, ['ephemeral']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await waitForSync(bob.page, 1);

    // Alice deletes it
    await alice.page.evaluate(async (id) => {
      await (window as any).__test.deleteItem(id);
      await (window as any).__test.triggerSync();
    }, ids[0]);
    await alice.page.waitForTimeout(1000);

    // Bob syncs and sees 0 active items
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.waitForTimeout(1000);
    const bobCountAfterDelete = await bob.page.evaluate(() =>
      (window as any).__test.getItemCount()
    );
    expect(bobCountAfterDelete).toBe(0);

    // Alice re-adds an item with the same name (different id)
    await addItems(alice.page, ['ephemeral']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    // Bob syncs and sees 1 active item again
    await bob.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await bob.page.waitForTimeout(1000);
    const bobCountAfterReAdd = await bob.page.evaluate(() =>
      (window as any).__test.getItemCount()
    );
    expect(bobCountAfterReAdd).toBe(1);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('many items sync correctly', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-7');

    // Alice adds 20 items
    const names = Array.from({ length: 20 }, (_, i) => `item-${String(i).padStart(3, '0')}`);
    await addItems(alice.page, names);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(2000);

    // Bob joins and should see all 20
    const bob = await createClientPage(browser, 'bob', 'room-general-7');
    const synced = await waitForSync(bob.page, 20);
    expect(synced).toBe(true);

    const bobCount = await bob.page.evaluate(() => (window as any).__test.getItemCount());
    expect(bobCount).toBe(20);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await bob.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
    await bob.context.close();
  });

  test('sync state transitions correctly', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-8');

    // After createClient, should be ready
    const state = await alice.page.evaluate(() => (window as any).__test.getSyncState());
    expect(state).toBe('ready');

    // Add items and sync — should go through syncing → ready
    await alice.page.evaluate(() => (window as any).__test.clearConsoleLogs());
    await addItems(alice.page, ['state-test']);
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    const logs = await alice.page.evaluate(() => (window as any).__test.getConsoleLogs());
    const stateLogs = logs.filter((l: string) => l.includes('[test] sync state:'));

    // Should have seen syncing then ready
    const hasSyncing = stateLogs.some((l: string) => l.includes('syncing'));
    const hasReady = stateLogs.some((l: string) => l.includes('ready'));
    expect(hasSyncing).toBe(true);
    expect(hasReady).toBe(true);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
  });

  test('pending changes are cleared after successful sync', async ({ browser }) => {
    const alice = await createClientPage(browser, 'alice', 'room-general-9');

    // Add items — should create pending changes
    await addItems(alice.page, ['pending-1', 'pending-2']);

    const pendingBefore = await alice.page.evaluate(() =>
      (window as any).__test.getPendingChangeCount()
    );
    expect(pendingBefore).toBeGreaterThan(0);

    // Sync — pending changes should be cleared
    await alice.page.evaluate(async () => {
      await (window as any).__test.triggerSync();
    });
    await alice.page.waitForTimeout(1000);

    const pendingAfter = await alice.page.evaluate(() =>
      (window as any).__test.getPendingChangeCount()
    );
    expect(pendingAfter).toBe(0);

    await alice.page.evaluate(() => (window as any).__test.disconnect());
    await alice.context.close();
  });
});
