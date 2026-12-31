// Only the private Windows reader inserts a per-process write token and
// permits loopback connections. The static site has neither capability.
const token = document.querySelector('meta[name="private-recorder"]')?.content;
export const usesFolder = location.hostname === '127.0.0.1' && location.protocol === 'http:' &&
  window === top && /^[0-9a-f]{64}$/.test(token || '');

export async function saveCopy(meta, audio) {
  if (!usesFolder) throw new Error('Folder unavailable');
  const timeline = new TextEncoder().encode(JSON.stringify(meta));
  // One binary request keeps the two parts together without encoding audio
  // as text. The server resolves the destination and generates all filenames.
  const response = await fetch('/_private/recording', {
    method:'POST', mode:'same-origin', credentials:'omit', redirect:'error',
    cache:'no-store', referrerPolicy:'same-origin', signal:AbortSignal.timeout(90000),
    headers:{
      'Content-Type':'application/octet-stream',
      'X-Storybooks-Write':token,
      'X-Timeline-Bytes':String(timeline.length),
      'X-Recording-Type':audio.type.split(';')[0]
    },
    body:new Blob([timeline, audio])
  });
  if (!response.ok || (await response.json()).saved !== meta.id) throw new Error('Copy unconfirmed');
}
