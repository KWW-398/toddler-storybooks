export function audioExtension(blob) {
  if (/mp4|m4a/i.test(blob.type)) return 'm4a';
  return /ogg/i.test(blob.type) ? 'ogg' : 'webm';
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

// Read bounded chunks for the checksum. Reuse the original blobs as ZIP parts.
async function crc32(blob) {
  let crc = 0xffffffff;
  const chunk = 256 * 1024;
  for (let pos = 0; pos < blob.size; pos += chunk) {
    const bytes = new Uint8Array(await blob.slice(pos, pos + chunk).arrayBuffer());
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  }
  return ~crc >>> 0;
}

function tooLarge() {
  throw Object.assign(new RangeError('Download these sessions individually.'), {code:'archive-too-large'});
}

// ZIP32 stored entries. Audio is already compressed, and no codec is needed
// to extract either file. Each pair shares a safe, unique filename stem.
export async function sessionArchive(sessions, getAudio) {
  const count = sessions.length * 2;
  if (count >= 0xffff) tooLarge();
  const encoder = new TextEncoder();
  const parts = [], directory = [];
  const ids = new Set();
  let offset = 0, directorySize = 0;

  async function add(filename, blob, date) {
    const name = encoder.encode(filename);
    const nextOffset = offset + 30 + name.length + blob.size;
    directorySize += 46 + name.length;
    if (nextOffset + directorySize + 22 >= 0xffffffff) tooLarge();
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // ZIP 2.0, flags and method left zero
    const year = Math.max(1980, Math.min(2107, date.getFullYear()));
    local.setUint16(10, date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1, true);
    local.setUint16(12, (year - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate(), true);
    local.setUint32(14, await crc32(blob), true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, name.length, true);
    parts.push(local, name, blob);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    // Version needed through extra field length are identical in both records.
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6);
    central.setUint32(42, offset, true);
    directory.push(central, name);
    offset = nextOffset;
  }

  for (const session of sessions) {
    const {id, startedAt} = session;
    if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) || ids.has(id)) {
      throw new Error('Invalid or duplicate recording ID');
    }
    ids.add(id);
    const date = new Date(startedAt);
    const stem = 'reading-' + date.toISOString().replace(/[:.]/g, '-') + '-' + id;
    const audio = await getAudio(id);
    await add(stem + '.' + audioExtension(audio), audio, date);
    await add(stem + '.json', new Blob([JSON.stringify(session, null, 2)]), date);
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], {type:'application/zip'});
}
