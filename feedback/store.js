// Only opaque IDs, receipt state and start times are in cleartext. Keep audio separate so opening
// the session list never loads every recording into memory.
const enc = new TextEncoder();
const dec = new TextDecoder();
const retention = 30 * 24 * 60 * 60 * 1000;

function failure(code) {
  return Object.assign(new Error(code), { code });
}

async function derive(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: enc.encode(salt) },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

function params(iv, label) {
  return { name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(label)) };
}

async function seal(key, label, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt(params(iv, label), key, data) };
}

function unseal(key, label, record) {
  return crypto.subtle.decrypt(params(record.iv, label), key, record.data);
}

function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('toddler-storybooks-feedback', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('settings');
      db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
      db.createObjectStore('audio');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export async function openStore() {
  if (!globalThis.crypto?.subtle || !crypto.randomUUID || !globalThis.indexedDB) throw failure('unsupported');
  const db = await connect();
  let header = null, key, attempt = 0;

  // Check the salt inside the same transaction as each operation. A reset
  // always rotates it, even if the new passphrase happens to be the same.
  function run(mode, action, expected = header) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['settings', 'sessions', 'audio'], mode);
      const settings = tx.objectStore('settings');
      const current = settings.get('vault');
      let results = [];
      current.onsuccess = () => {
        try {
          if (expected !== null && current.result?.salt !== expected?.salt) {
            lock();
            throw failure('store-changed');
          }
          results = action(tx.objectStore('sessions'), tx.objectStore('audio'), settings, current) || [];
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.onabort = () => reject(tx.error || failure('aborted'));
      tx.oncomplete = () => resolve(results.map(request => request.result));
    });
  }

  // Prune without a passphrase and without reading any audio.
  [header] = await run('readwrite', (sessions, audio, settings, current) => {
    const expired = sessions.index('startedAt').getAllKeys(IDBKeyRange.upperBound(Date.now() - retention));
    expired.onsuccess = () => {
      for (const id of expired.result) {
        sessions.delete(id);
        audio.delete(id);
      }
    };
    return [current];
  });

  function lock() {
    attempt++;
    key = null;
  }

  function unlocked(expected = key) {
    if (!key || expected !== key) throw failure('locked');
    return key;
  }

  async function details(secret, row) {
    const bytes = await unseal(secret, ['session', row.id, row.startedAt], row.payload);
    return JSON.parse(dec.decode(bytes));
  }

  return {
    get hasPassphrase() { return !!header?.check; },
    lock,
    async unlock(passphrase) {
      lock();
      if (typeof passphrase !== 'string' || !passphrase.trim()) throw failure('wrong-passphrase');
      const ticket = attempt;
      const before = header;
      const salt = before?.check ? before.salt : crypto.randomUUID();
      const secret = await derive(passphrase, salt);
      let next = before;
      if (before?.check) {
        try { await unseal(secret, 'check', before.check); }
        catch (error) {
          if (error.name === 'OperationError') {
            // A different tab may have set a new passphrase since we opened.
            await run('readonly', () => {}, before);
            throw failure('wrong-passphrase');
          }
          throw error;
        }
      } else {
        next = { salt, check: await seal(secret, 'check', enc.encode('feedback')) };
      }
      await run('readwrite', (_, __, settings) => {
        if (ticket !== attempt) throw failure('locked');
        if (next !== before) settings.put(next, 'vault');
      }, before);
      header = next;
      if (ticket !== attempt) throw failure('locked');
      key = secret;
    },
    async tablet() {
      const secret = unlocked();
      const [record] = await run('readonly', (_, __, settings) => [settings.get('tablet')]);
      if (!record) return null;
      const bytes = await unseal(secret, ['tablet', header.salt], record);
      unlocked(secret);
      return JSON.parse(dec.decode(bytes));
    },
    async setTablet(device) {
      const secret = unlocked();
      const record = device && await seal(secret, ['tablet', header.salt], enc.encode(JSON.stringify(device)));
      await run('readwrite', (_, __, settings) => {
        unlocked(secret);
        if (record) settings.put(record, 'tablet');
        else settings.delete('tablet');
      });
    },
    async save(meta, blob, target = null) {
      const secret = unlocked();
      const { id, startedAt } = meta;
      if (!id || !Number.isFinite(startedAt)) throw failure('invalid-session');
      const data = enc.encode(JSON.stringify({ meta, type: blob.type }));
      const payload = await seal(secret, ['session', id, startedAt], data);
      const recording = await seal(secret, ['audio', id, startedAt], await blob.arrayBuffer());
      await run('readwrite', (sessions, audio) => {
        unlocked(secret);
        sessions.put({ id, startedAt, payload, target });
        audio.put(recording, id);
      });
    },
    async list() {
      const secret = unlocked();
      const [rows] = await run('readonly', sessions => [sessions.index('startedAt').getAll()]);
      const list = await Promise.all(rows.reverse().map(async row => (await details(secret, row)).meta));
      unlocked(secret);
      return list;
    },
    // Existing rows have no receipt. A successful folder save is remembered
    // on that row only, so deleting a folder copy does not recreate it later.
    async pendingCopies(target = null) {
      const secret = unlocked();
      const [rows] = await run('readonly', sessions => [sessions.getAll()]);
      unlocked(secret);
      return new Set(rows.filter(row => !row.copied && (row.target ?? null) === target).map(row => row.id));
    },
    async markCopied(id) {
      const secret = unlocked();
      await run('readwrite', sessions => {
        unlocked(secret);
        const req = sessions.get(id);
        req.onsuccess = () => {
          if (req.result && key === secret) sessions.put({...req.result, copied:true});
        };
      });
    },
    async audio(id) {
      const secret = unlocked();
      const [row, recording] = await run('readonly', (sessions, audio) => [sessions.get(id), audio.get(id)]);
      if (!row || !recording) throw failure('not-found');
      const { type } = await details(secret, row);
      const data = await unseal(secret, ['audio', id, row.startedAt], recording);
      unlocked(secret);
      return new Blob([data], { type });
    },
    async remove(id) {
      const secret = unlocked();
      await run('readwrite', (sessions, audio) => {
        unlocked(secret);
        sessions.delete(id);
        audio.delete(id);
      });
    },
    async clear() {
      lock();
      const next = { salt: crypto.randomUUID() };
      await run('readwrite', (sessions, audio, settings) => {
        sessions.clear();
        audio.clear();
        settings.delete('tablet');
        settings.put(next, 'vault');
      });
      header = next;
    }
  };
}
