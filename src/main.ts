import { SynclibDatabase, SynclibOperation } from '@synclib-io/core';
import { SyncClient, SyncState, ChannelRole, RepairDirection, ConnectionState } from '@synclib-io/sync';
import { generateTestToken } from './auth';

// --- DOM Elements ---
const userIdInput = document.getElementById('userId') as HTMLInputElement;
const roomIdInput = document.getElementById('roomId') as HTMLInputElement;
const connectBtn = document.getElementById('connectBtn') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLSpanElement;
const itemNameInput = document.getElementById('itemName') as HTMLInputElement;
const addBtn = document.getElementById('addBtn') as HTMLButtonElement;
const itemList = document.getElementById('itemList') as HTMLUListElement;
const eventLog = document.getElementById('eventLog') as HTMLDivElement;
const clearLogBtn = document.getElementById('clearLog') as HTMLButtonElement;
const resetBtn = document.getElementById('resetBtn') as HTMLButtonElement;
const resetAllBtn = document.getElementById('resetAllBtn') as HTMLButtonElement;

// --- State ---
let db: SynclibDatabase | null = null;
let syncClient: SyncClient | null = null;
let connected = false;

// --- Logging ---
function log(msg: string, cls: string = '') {
  const entry = document.createElement('div');
  entry.className = `log-entry ${cls}`;
  const ts = new Date().toLocaleTimeString('en-US', { hour12: false, fractionalSecondDigits: 3 } as any);
  entry.textContent = `[${ts}] ${msg}`;
  eventLog.prepend(entry);
}

clearLogBtn.addEventListener('click', () => { eventLog.innerHTML = ''; });

// --- Status ---
function setStatus(text: string, cls: string) {
  statusEl.textContent = text;
  statusEl.className = `status ${cls}`;
}

// --- Database ---
async function initDatabase(): Promise<SynclibDatabase> {
  const userId = userIdInput.value;
  const roomId = roomIdInput.value;
  const dbName = `test_${userId}_${roomId}.db`;

  log(`Opening database: ${dbName}`);
  const database = await SynclibDatabase.open({ databaseName: dbName, wasmUrl: '/sql-wasm.wasm' });

  // Table is created by the schema manager during sync handshake.
  // Don't CREATE TABLE here — let the server's SchemaManager migration handle it
  // so column types (especially document BLOB) match what the sync client expects.

  log('Database initialized');
  return database;
}

// --- Item CRUD ---
function generateId(): string {
  return crypto.randomUUID();
}

async function addItem() {
  if (!db || !connected) return;
  const name = itemNameInput.value.trim();
  if (!name) return;

  const id = generateId();
  const roomId = roomIdInput.value;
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

  itemNameInput.value = '';
  log(`Added item: ${name} (${id.slice(0, 8)}...)`, 'push');
  refreshItemList();

  // Trigger sync
  syncClient?.notifyLocalChange();
}

async function deleteItem(id: string) {
  if (!db || !connected) return;
  const now = Date.now();

  await db.write({
    tableName: 'items',
    rowId: id,
    operation: SynclibOperation.DELETE,
    sql: `UPDATE items SET deleted_at = ?, last_modified_ms = ? WHERE id = ?`,
    params: [now, now, id],
    data: JSON.stringify({ id, room_id: roomIdInput.value, deleted_at: now, last_modified_ms: now }),
  });

  log(`Deleted item ${id.slice(0, 8)}...`, 'push');
  refreshItemList();

  syncClient?.notifyLocalChange();
}

function refreshItemList() {
  if (!db) return;
  const roomId = roomIdInput.value;

  // Use json() to convert JSONB blobs back to text for reading
  const rows = db.read(
    `SELECT id, json(document) as document, last_modified_ms FROM items WHERE room_id = ? AND deleted_at IS NULL ORDER BY last_modified_ms DESC`,
    [roomId]
  );

  itemList.innerHTML = '';
  for (const row of rows) {
    let name = '(unnamed)';
    try {
      const doc = typeof row.document === 'string' ? JSON.parse(row.document) : row.document;
      if (doc?.name) name = doc.name;
    } catch {}

    const li = document.createElement('li');
    li.innerHTML = `
      <span class="item-name">${escapeHtml(name)}</span>
      <span class="item-id">${row.id.slice(0, 8)}</span>
    `;
    const delBtn = document.createElement('button');
    delBtn.className = 'danger small';
    delBtn.textContent = 'Delete';
    delBtn.onclick = () => deleteItem(row.id);
    li.appendChild(delBtn);
    itemList.appendChild(li);
  }
}

function escapeHtml(s: string): string {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// --- Connect / Disconnect ---
async function connect() {
  const userId = userIdInput.value.trim();
  const roomId = roomIdInput.value.trim();
  if (!userId || !roomId) {
    log('User ID and Room ID are required', 'error');
    return;
  }

  setStatus('connecting', 'connecting');
  connectBtn.disabled = true;

  try {
    db = await initDatabase();

    const clientId = `test_${userId}_${roomId}_${Date.now()}`;
    const serverUrl = 'ws://localhost:4444/socket';

    syncClient = new SyncClient({
      db,
      serverUrl,
      clientId,
      channels: [
        {
          topic: `sync:room:${roomId}`,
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
      ],
      syncOnWriteDebounce: 200,
    });

    // Event listeners
    syncClient.onSyncStateChange((state: SyncState) => {
      log(`Sync state: ${state}`, 'state');
      if (state === SyncState.READY) {
        setStatus('ready', 'ready');
        refreshItemList();
      } else if (state === SyncState.SYNCING) {
        setStatus('syncing', 'syncing');
      } else if (state === SyncState.DISCONNECTED) {
        setStatus('disconnected', 'disconnected');
      }
    });

    syncClient.onStateChange((state: ConnectionState) => {
      log(`Connection state: ${state}`, 'state');
    });

    syncClient.onRemoteChange((change: any) => {
      log(`Remote ${change.operation} on ${change.table}: ${change.row_id?.slice(0, 8)}...`, 'pull');
      refreshItemList();
    });

    syncClient.onSyncComplete((event: any) => {
      log(
        `Sync complete: pulled=${event.totalRowsPulled} pushed=${event.totalChangesPushed} acked=${event.totalChangesSucceeded}`,
        'pull'
      );
      refreshItemList();
    });

    syncClient.onMerkleVerification?.((event: any) => {
      log(`Merkle verification: mismatches=${event.hadMismatches} repaired=${event.repairedTables?.join(',')}`, 'merkle');
    });

    syncClient.onSyncComplete((event: any) => {
      // After sync completes, show row_hash coverage
      if (db) {
        try {
          const rows = db.read(
            `SELECT row_hash FROM items WHERE room_id = ? AND deleted_at IS NULL`,
            [roomIdInput.value]
          );
          const withHash = rows.filter((r: any) => r.row_hash && r.row_hash.length === 64).length;
          const sentinel = rows.filter((r: any) => r.row_hash === '').length;
          const nullHash = rows.length - withHash - sentinel;
          if (rows.length > 0) {
            log(`row_hash coverage: ${withHash}/${rows.length} hashed, ${sentinel} sentinel, ${nullHash} null`, 'merkle');
          }
        } catch {}
      }
    });

    await syncClient.initialize();

    const token = await generateTestToken(userId);
    await syncClient.connect(token);
    await syncClient.sync();

    connected = true;
    addBtn.disabled = false;
    connectBtn.disabled = false;
    connectBtn.textContent = 'Disconnect';
    connectBtn.className = 'danger';
    setStatus('connected', 'connected');
    log(`Connected as ${userId} in ${roomId}`);

    refreshItemList();
  } catch (err: any) {
    setStatus('error', 'error');
    log(`Connection error: ${err.message}`, 'error');
    connectBtn.disabled = false;
  }
}

async function disconnect() {
  log('Disconnecting...');
  connected = false;
  addBtn.disabled = true;
  connectBtn.textContent = 'Connect';
  connectBtn.className = '';
  connectBtn.disabled = true;

  try {
    if (syncClient) {
      await syncClient.disconnect();
      syncClient = null;
    }
    if (db) {
      await db.close();
      db = null;
    }
  } catch (err: any) {
    log(`Disconnect error: ${err.message}`, 'error');
  }

  connectBtn.disabled = false;
  setStatus('disconnected', 'disconnected');
  itemList.innerHTML = '';
  log('Disconnected');
}

// --- Event Bindings ---
connectBtn.addEventListener('click', () => {
  if (connected) {
    disconnect();
  } else {
    connect();
  }
});

addBtn.addEventListener('click', addItem);
itemNameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addItem();
});

resetBtn.addEventListener('click', async () => {
  if (connected) await disconnect();
  // Delete all IndexedDB databases for this origin
  const dbs = await indexedDB.databases();
  for (const dbInfo of dbs) {
    if (dbInfo.name) {
      indexedDB.deleteDatabase(dbInfo.name);
      log(`Deleted IndexedDB: ${dbInfo.name}`);
    }
  }
  log('All local databases cleared. Server data unchanged.');
});

resetAllBtn.addEventListener('click', async () => {
  if (connected) await disconnect();
  // Clear server
  try {
    await fetch('http://localhost:4444/api/test/items', { method: 'DELETE' });
    log('Server items cleared.');
  } catch (err: any) {
    log(`Failed to clear server: ${err.message}`, 'error');
  }
  // Clear local
  const dbs = await indexedDB.databases();
  for (const dbInfo of dbs) {
    if (dbInfo.name) {
      indexedDB.deleteDatabase(dbInfo.name);
      log(`Deleted IndexedDB: ${dbInfo.name}`);
    }
  }
  log('All data cleared (server + local).');
});

log('Test harness loaded. Enter User/Room IDs and click Connect.');
