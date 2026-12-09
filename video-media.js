export const videoLimit = 32 * 1024 * 1024;
export const videoTypes = ['video/mp4', 'video/webm'];
const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'];

export function youtubeId(value) {
  let url;
  try { url = new URL(value); }
  catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  let id;
  if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
  else if (youtubeHosts.includes(url.hostname)) {
    id = url.pathname === '/watch' ? url.searchParams.get('v') :
      url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
  }
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}
export function videoDetails(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const thumbnail = input.thumbnail || '';
  const youtube = youtubeId(input.url);
  if (!title || title.length > 100 || description.length > 300) {
    throw Object.assign(new Error('Enter a title up to 100 characters and a description up to 300 characters.'), { status: 400 });
  }
  if (thumbnail && (typeof thumbnail !== 'string' || thumbnail.length > 260000 ||
      !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(thumbnail))) {
    throw Object.assign(new Error('The thumbnail could not be saved. Try a smaller image.'), { status: 400 });
  }
  return { title, description, thumbnail, youtube };
}
