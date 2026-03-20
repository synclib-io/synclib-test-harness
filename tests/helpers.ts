import { Browser, Page, BrowserContext } from '@playwright/test';

export interface ClientPage {
  page: Page;
  context: BrowserContext;
}

/**
 * Create a new browser context + page, navigate to test-client.html,
 * call createClient, and wait for the client to be ready.
 */
export async function createClientPage(
  browser: Browser,
  userId: string,
  roomId: string
): Promise<ClientPage> {
  const context = await browser.newContext();
  const page = await context.newPage();

  // Forward browser console to Node for debugging
  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log(`[browser ${userId}] ERROR: ${msg.text()}`);
    }
  });

  await page.goto('/test-client.html');

  // Wait for the test-api script to load
  await page.waitForFunction(() => (window as any).__test !== undefined, null, {
    timeout: 10_000,
  });

  // Create the sync client
  await page.evaluate(
    ({ userId, roomId }) => (window as any).__test.createClient(userId, roomId),
    { userId, roomId }
  );

  // Wait for sync to be ready
  const isReady = await page.evaluate(
    () => (window as any).__test.waitForReady(15000)
  );
  if (!isReady) {
    throw new Error(`Client for ${userId} in ${roomId} did not become ready`);
  }

  return { page, context };
}

/**
 * Create a new browser context + page with custom SyncClient options.
 */
export async function createClientPageWithOptions(
  browser: Browser,
  userId: string,
  roomId: string,
  options: { syncTimeout?: number; merkleVerifyInterval?: number }
): Promise<ClientPage> {
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log(`[browser ${userId}] ERROR: ${msg.text()}`);
    }
  });

  await page.goto('/test-client.html');

  await page.waitForFunction(() => (window as any).__test !== undefined, null, {
    timeout: 10_000,
  });

  await page.evaluate(
    ({ userId, roomId, options }) => (window as any).__test.createClient(userId, roomId, undefined, options),
    { userId, roomId, options }
  );

  const isReady = await page.evaluate(
    () => (window as any).__test.waitForReady(15000)
  );
  if (!isReady) {
    throw new Error(`Client for ${userId} in ${roomId} did not become ready`);
  }

  return { page, context };
}

/**
 * Add multiple items by name.
 */
export async function addItems(page: Page, names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const id = await page.evaluate(
      (n) => (window as any).__test.addItem(n),
      name
    );
    ids.push(id);
  }
  return ids;
}

/**
 * Wait until the client page has at least `expectedCount` items.
 */
export async function waitForSync(
  page: Page,
  expectedCount: number,
  timeout: number = 15000
): Promise<boolean> {
  return page.evaluate(
    ({ n, t }) => (window as any).__test.waitForItemCount(n, t),
    { n: expectedCount, t: timeout }
  );
}

/**
 * Reset the server's test data.
 */
export async function resetServer(): Promise<void> {
  const res = await fetch('http://localhost:4444/api/test/items', {
    method: 'DELETE',
  });
  if (!res.ok) {
    console.warn(`resetServer returned ${res.status}: ${res.statusText}`);
  }
}
