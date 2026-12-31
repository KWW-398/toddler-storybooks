const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

// The static site has no package.json declaring .js files as modules.
const source = readFileSync(require.resolve('./export.js'));
const exporter = import('data:text/javascript;base64,' + source.toString('base64'));
const session = {
  id: '00000000-0000-4000-8000-000000000001', startedAt: Date.UTC(2026, 11, 31),
  durationMs: 1600, events: [{ms: 1300, type: 'idea', screen: '故事書'}]
};

test('ZIP pairs each recording with its UTF-8 timeline and preserves the original bytes', async () => {
  const {sessionArchive, audioExtension} = await exporter;
  const sessions = [session, {...session, id: session.id.slice(0, -1) + '2'}];
  const audio = new Map([
    [sessions[0].id, new Blob(['123456789'], {type:'audio/mp4; codecs=mp4a.40.2'})],
    [sessions[1].id, new Blob([Buffer.alloc(300000, 0xff)], {type:'audio/ogg; codecs=opus'})]
  ]);
  assert.equal(audioExtension(new Blob([], {type:'audio/webm'})), 'webm');
  const zip = await sessionArchive(sessions, async id => audio.get(id));
  assert.equal(zip.type, 'application/zip');
  const data = Buffer.from(await zip.arrayBuffer());
  const end = data.length - 22;
  assert.equal(data.readUInt32LE(end), 0x06054b50);
  assert.equal(data.readUInt16LE(end + 10), 4);
  let pos = data.readUInt32LE(end + 16);
  assert.equal(pos + data.readUInt32LE(end + 12), end);
  for (let i = 0; i < 4; i++) {
    assert.equal(data.readUInt32LE(pos), 0x02014b50);
    const offset = data.readUInt32LE(pos + 42);
    const len = data.readUInt16LE(pos + 28);
    const name = data.toString('utf8', pos + 46, pos + 46 + len);
    const meta = sessions[Math.floor(i / 2)];
    const ext = ['m4a', 'json', 'ogg', 'json'][i];
    assert.equal(name, 'reading-2026-12-31T00-00-00-000Z-' + meta.id + '.' + ext);
    assert.equal(data.readUInt32LE(offset), 0x04034b50);
    assert.equal(data.toString('utf8', offset + 30, offset + 30 + len), name);
    const start = offset + 30 + len;
    const bytes = data.subarray(start, start + data.readUInt32LE(offset + 18));
    if (i === 0) assert.equal(data.readUInt32LE(offset + 14), 0xcbf43926);
    if (ext === 'json') assert.deepEqual(JSON.parse(bytes.toString()), meta);
    else assert.deepEqual(bytes, Buffer.from(await audio.get(meta.id).arrayBuffer()));
    pos += 46 + len;
  }
  assert.equal(pos, end);
});

test('ZIP refuses unsafe names and ZIP32 overflows before reading payloads', async () => {
  const {sessionArchive} = await exporter;
  await assert.rejects(sessionArchive([{...session,id:'../escape'}]), /Invalid/);
  await assert.rejects(sessionArchive(Array(32768)), {code:'archive-too-large'});
  await assert.rejects(sessionArchive([session], async () => ({size:0xfffffffe})), {code:'archive-too-large'});
});
