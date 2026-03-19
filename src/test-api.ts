import { SynclibDatabase, SynclibOperation } from 'synclib';
import { SyncClient, SyncState, ChannelRole, RepairDirection } from 'synclib-sync';
import { generateTestToken } from './auth';

// --- Console capture ---
const consoleLogs: string[] = [];
const origLog = console.log.bind(console);
console.log = (...args: any[]) => {
  const msg = args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  consoleLogs.push(msg);
  origLog(...args);
};

// --- State ---
let db: SynclibDatabase | null = null;
let syncClient: SyncClient | null = null;
let ready = false;
let roomId = '';

interface ChannelConfig {
  topic: string;
  role: string;
  tables: Array<{
    name: string;
    direction: string;
    hashColumns: string[];
  }>;
  params: Record<string, string>;
}

// --- API exposed on window ---
const testApi = {
  async createClient(
    userId: string,
    roomIdParam: string,
    channels?: ChannelConfig[]
  ) {
    roomId = roomIdParam;
    const dbName = `test_${userId}_${roomIdParam}_${Date.now()}.db`;

    db = await SynclibDatabase.open({ databaseName: dbName, wasmUrl: '/sql-wasm.wasm' });

    const clientId = `test_${userId}_${roomIdParam}_${Date.now()}`;
    const serverUrl = 'ws://localhost:4444/socket';

    const defaultChannels = [
      {
        topic: `sync:room:${roomIdParam}`,
        role: ChannelRole.BIDIRECTIONAL,
        tables: [
          {
            name: 'items',
            direction: RepairDirection.LWW,
            hashColumns: ['last_modified_ms'],
          },
        ],
        params: { user_id: userId },
      },
    ];

    syncClient = new SyncClient({
      db,
      serverUrl,
      clientId,
      channels: channels
        ? channels.map(ch => ({
            ...ch,
            role: (ChannelRole as any)[ch.role] ?? ChannelRole.BIDIRECTIONAL,
            tables: ch.tables.map(t => ({
              ...t,
              direction: (RepairDirection as any)[t.direction] ?? RepairDirection.LWW,
            })),
          }))
        : defaultChannels,
      syncOnWriteDebounce: 200,
    });

    syncClient.onSyncStateChange((state: SyncState) => {
      console.log(`[test] sync state: ${state}`);
      if (state === SyncState.READY) {
        ready = true;
      } else if (state === SyncState.DISCONNECTED) {
        ready = false;
      }
    });

    syncClient.onRemoteChange((change: any) => {
      console.log(`[test] remote change: ${change.operation} ${change.table} ${change.row_id}`);
    });

    syncClient.onSyncComplete((event: any) => {
      console.log(`[test] sync complete: pulled=${event.totalRowsPulled} pushed=${event.totalChangesPushed} acked=${event.totalChangesSucceeded}`);
    });

    await syncClient.initialize();

    const token = await generateTestToken(userId);
    await syncClient.connect(token);
    await syncClient.sync();

    ready = true;
    console.log('[test] client created and connected');
  },

  async addItem(name: string): Promise<string> {
    if (!db || !syncClient) throw new Error('Client not initialized');

    const id = crypto.randomUUID();
    const now = Date.now();
    const doc = JSON.stringify({ name });

    await db.write({
      tableName: 'items',
      rowId: id,
      operation: SynclibOperation.INSERT,
      sql: `INSERT OR REPLACE INTO items (id, document, room_id, last_modified_ms) VALUES (?, jsonb(?), ?, ?)`,
      params: [id, doc, roomId, now],
      data: JSON.stringify({ id, document: doc, room_id: roomId, last_modified_ms: now }),
    });

    syncClient.notifyLocalChange();
    return id;
  },

  getItems(): any[] {
    if (!db) return [];
    return db.read(
      `SELECT id, json(document) as document, room_id, last_modified_ms FROM items WHERE room_id = ? AND deleted_at IS NULL ORDER BY last_modified_ms DESC`,
      [roomId]
    );
  },

  getItemCount(): number {
    if (!db) return 0;
    try {
      const rows = db.read(
        `SELECT COUNT(*) as cnt FROM items WHERE room_id = ? AND deleted_at IS NULL`,
        [roomId]
      );
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  },

  getPendingChangeCount(): number {
    if (!db) return 0;
    try {
      const rows = db.read(`SELECT COUNT(*) as cnt FROM _synclib_changes`, []);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  },

  getConsoleLogs(): string[] {
    return [...consoleLogs];
  },

  async disconnect() {
    ready = false;
    if (syncClient) {
      await syncClient.disconnect();
      syncClient = null;
    }
    if (db) {
      await db.close();
      db = null;
    }
  },

  execSql(sql: string, params: any[] = []): any[] {
    if (!db) throw new Error('Client not initialized');
    return db.read(sql, params);
  },

  isReady(): boolean {
    return ready;
  },

  async waitForItemCount(n: number, timeoutMs: number = 15000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (testApi.getItemCount() >= n) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    return testApi.getItemCount() >= n;
  },

  async waitForReady(timeoutMs: number = 15000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (ready) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    return ready;
  },

  async triggerSync() {
    if (!syncClient) throw new Error('Client not initialized');
    await syncClient.sync();
  },
};

// Expose on window
(window as any).__test = testApi;

document.getElementById('status')!.textContent = 'ready';
console.log('[test] test-api loaded');
