// The PC and the tablet use separate credentials. The live site has no
// destination until the parent pairs this browser with their Windows reader.
const token = document.querySelector('meta[name="private-recorder"]')?.content;
export const onPC = location.hostname === '127.0.0.1' && location.protocol === 'http:' &&
  window === top && /^[0-9a-f]{64}$/.test(token || '');
export const live = window === top && ['https://toddler-storybooks.vercel.app',
  'https://kww-398.github.io'].includes(location.origin);
const validHost = host => /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net:8443$/.test(host);
const validToken = value => /^[A-Za-z0-9_-]{43}$/.test(value);
let tablet, invite;
export let usesFolder = onPC;
export const pairedHost = () => tablet?.host;
export const targetId = () => tablet?.id ?? null;
export const invitedHost = () => invite?.host;

// Invitation fragments are local to this page. Remove them immediately, even
// when malformed. No invite is ever included in a shelf URL or a referrer.
function readInvitation() {
  if (!location.hash.startsWith('#pair=')) return;
  const [host, code, extra] = location.hash.slice(6).split('!');
  history.replaceState(null, '', location.pathname + location.search);
  invite = live && validHost(host) && validToken(code) && extra === undefined ? {host, code} : null;
}
readInvitation();

export function selectTablet(device) {
  if (device && (!live || !validHost(device.host) || !validToken(device.token) ||
      !/^[a-f0-9-]{36}$/.test(device.id))) throw new Error('Invalid paired device');
  tablet = device;
  usesFolder = onPC || !!tablet;
}

export async function connectTablet(store) {
  if (!live || !invite) throw new Error('No invitation');
  const {host, code} = invite;
  const response = await fetch('https://' + host + '/pair', {
    method:'POST', mode:'cors', credentials:'omit', redirect:'error',
    cache:'no-store', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(15000),
    headers:{ Authorization:'Bearer ' + code }
  });
  if (!response.ok) throw new Error('Pairing declined');
  const result = await response.json();
  const device = {host, id:result.id, token:result.token};
  if (!validToken(device.token) || !/^[a-f0-9-]{36}$/.test(device.id)) throw new Error('Invalid response');
  await store.setTablet(device);
  selectTablet(device);
  invite = null;
}

export function cancelInvitation() { invite = null; }

export async function saveCopy(meta, audio) {
  if (!usesFolder) throw new Error('Folder unavailable');
  const timeline = new TextEncoder().encode(JSON.stringify(meta));
  // One binary request keeps the two parts together without encoding audio
  // as text. The server resolves the destination and generates all filenames.
  const url = onPC ? '/_private/recording' : 'https://' + tablet.host + '/recording';
  const response = await fetch(url, {
    method:'POST', mode:onPC ? 'same-origin' : 'cors', credentials:'omit', redirect:'error',
    cache:'no-store', referrerPolicy:'same-origin', signal:AbortSignal.timeout(120000),
    headers:{
      'Content-Type':'application/octet-stream',
      ...(onPC ? {'X-Storybooks-Write':token} : {Authorization:'Bearer ' + tablet.token}),
      'X-Timeline-Bytes':String(timeline.length),
      'X-Recording-Type':audio.type.split(';')[0]
    },
    body:new Blob([timeline, audio])
  });
  if (!response.ok || (await response.json()).saved !== meta.id) throw new Error('Copy unconfirmed');
}
