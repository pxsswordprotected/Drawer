const MAX_IMAGE_BYTES = 64_000;
const MAX_CACHE_BYTES = 20_000_000;

// Page keys are strings. The numeric key holds the running total and a monotonic
// access counter, so even simultaneous hits have a strict order across restarts.
const TOTALS = 0;
type Totals = { bytes: number; clock: number };

let connection: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (connection) return connection;
  const request = indexedDB.open('drawer-previews', 1);
  connection = new Promise((resolve, reject) => {
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('images');
      db.createObjectStore('usage').createIndex('lastUsed', 'lastUsed');
    };
    request.onerror = () => {
      connection = undefined;
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      db.onclose = () => { connection = undefined; };
      resolve(db);
    };
  });
  return connection;
}

// All mutations share the same transaction scope. IndexedDB serializes them in
// creation order, including a delete or clear requested while a store is pending.
async function transaction(
  mode: 'readonly' | 'readwrite',
  run: (usage: IDBObjectStore, images: IDBObjectStore) => void
): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['usage', 'images'], mode, { durability: 'relaxed' });
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Preview transaction aborted'));
    try {
      run(tx.objectStore('usage'), tx.objectStore('images'));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export async function hasPreview(url: string): Promise<boolean> {
  let present = false;
  await transaction('readonly', (usage) => {
    const key = usage.getKey(url);
    key.onsuccess = () => { present = key.result !== undefined; };
  });
  return present;
}

function touch(usage: IDBObjectStore, totals: Totals, url: string, image: Blob) {
  usage.put({ size: image.size, lastUsed: ++totals.clock }, url);
  usage.put(totals, TOTALS);
}

export async function readPreview(url: string): Promise<Blob | undefined> {
  let image: Blob | undefined;
  await transaction('readwrite', (usage, images) => {
    // Requests finish in issue order; queue both reads without a round trip.
    const totals = usage.get(TOTALS);
    const request = images.get(url);
    request.onsuccess = () => {
      image = request.result;
      if (image) touch(usage, totals.result, url, image);
    };
  });
  return image;
}

export async function storePreview(url: string, image: Blob): Promise<void> {
  if (image.size > MAX_IMAGE_BYTES) throw new RangeError('Preview exceeds image byte limit');
  await transaction('readwrite', (usage, images) => {
    const stats = usage.get(TOTALS);
    const existing = usage.getKey(url);
    existing.onsuccess = () => {
      if (existing.result !== undefined) return;
      const totals: Totals = stats.result ?? { bytes: 0, clock: 0 };
      totals.bytes += image.size;
      const insert = () => {
        images.add(image, url);
        touch(usage, totals, url, image);
      };
      if (totals.bytes <= MAX_CACHE_BYTES) return insert();

      // Only page metadata has lastUsed. Evict without loading any image bytes.
      const oldest = usage.index('lastUsed').openCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result!;
        totals.bytes -= cursor.value.size;
        images.delete(cursor.primaryKey);
        cursor.delete();
        if (totals.bytes > MAX_CACHE_BYTES) cursor.continue();
        else insert();
      };
    };
  });
}

export function deletePreview(url: string | null): Promise<void> {
  return transaction('readwrite', (usage, images) => {
    if (url === null) {
      usage.clear();
      images.clear();
      return;
    }
    const stats = usage.get(TOTALS);
    const entry = usage.get(url);
    entry.onsuccess = () => {
      if (!entry.result) return;
      const totals: Totals = stats.result;
      totals.bytes -= entry.result.size;
      usage.put(totals, TOTALS);
      usage.delete(url);
      images.delete(url);
    };
  });
}
