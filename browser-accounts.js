import { samples } from './samples.js';
import { videoDetails, videoLimit, videoTypes } from './video-media.js';
import { mediaFile } from './local-media.js';
import { assignmentSelection } from './assignments.js';

export const browserWorkspaceKey = 'uptrack-browser-workspace';
const adminEmail = 'louisanderson477@gmail.com';
const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

function read() {
  const value = localStorage.getItem(browserWorkspaceKey);
  return value ? JSON.parse(value) : null;
}
function write(workspace) {
  localStorage.setItem(browserWorkspaceKey, JSON.stringify(workspace));
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    fail('Use a password of 12 to 128 characters.');
  }
}
async function hash(password, salt = toHex(crypto.getRandomValues(new Uint8Array(16)))) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const result = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: encoder.encode(salt),
  }, key, 256);
  return salt + ':' + toHex(new Uint8Array(result));
}
function canAdmin(person) {
  if (person.role !== 'admin') fail('Administrator access is required.', 403);
}
function signedIn(workspace, token) {
  const session = workspace?.sessions[token];
  const person = workspace?.users.find(user => user.id === session?.id);
  if (!person || session.expires <= Date.now()) fail('Sign in to continue.', 401);
  return person;
}
function persist(workspace) {
  write(workspace);
  return { ok: true };
}
function publicUser({ id, name, email, role }) {
  return { id, name, email, role };
}
function revokeSessions(workspace, person, except) {
  for (const [id, session] of Object.entries(workspace.sessions)) {
    if (session.id === person && id !== except) delete workspace.sessions[id];
  }
}

export function browserRequest(path, options) {
  const run = () => handleRequest(path, options);
  return navigator.locks ? navigator.locks.request(browserWorkspaceKey, run) : run();
}

async function handleRequest(path, { method = 'GET', data = {}, token } = {}) {
  let workspace = read();
  if (path === 'signup' && method === 'POST') {
    const name = data.name.trim();
    const email = data.email.trim().toLowerCase();
    if (!name || name.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a name and valid email.');
    validatePassword(data.password);
    const password = await hash(data.password);
    workspace = read() || {
      users: [],
      sessions: {},
      progress: {},
      videos: samples.map(([id, title, description, duration], cover) => ({
        id, title, description, duration, cover, url: `./videos/${id}.mp4`,
      })),
    };
    if (workspace.users.some(user => user.email === email)) fail('This email already belongs to an account.', 409);
    const role = email === adminEmail && !workspace.users.some(user => user.role === 'admin') ? 'admin' : 'learner';
    if (email === adminEmail && role !== 'admin') fail('Ask an administrator to create an account for this email.', 403);
    workspace.users.push({ id: crypto.randomUUID(), name, email, role, password });
    return persist(workspace);
  }
  if (path === 'login' && method === 'POST') {
    const person = workspace?.users.find(user => user.email === data.email.trim().toLowerCase());
    if (!person || person.password !== await hash(data.password, person.password.split(':')[0])) {
      fail('Email or password is incorrect.', 401);
    }
    workspace = read();
    if (!workspace?.users.some(user => user.id === person.id && user.password === person.password)) {
      fail('Account changed. Please sign in again.', 401);
    }
    const token = crypto.randomUUID();
    const now = Date.now();
    for (const [id, session] of Object.entries(workspace.sessions)) {
      if (session.expires <= now) delete workspace.sessions[id];
    }
    workspace.sessions[token] = { id: person.id, expires: now + 12 * 60 * 60 * 1000 };
    write(workspace);
    return { token };
  }
  let person = signedIn(workspace, token);
  if (path.startsWith('media/') && method === 'GET') {
    const id = path.slice(6);
    if (!workspace.videos.some(video => video.id === id && video.uploaded)) fail('Video file not found.', 404);
    const file = await mediaFile(id, 'get');
    if (!file) fail('This video file is missing from browser storage.', 404);
    return file;
  }
  if (path === 'workspace' && method === 'GET') {
    const admin = person.role === 'admin';
    return {
      users: (admin ? workspace.users : [person]).map(publicUser),
      videos: workspace.videos,
      progress: admin ? workspace.progress : { [person.id]: workspace.progress[person.id] || {} },
      required: workspace.assignments?.[person.id] || [],
      ...(admin ? { assignments: workspace.assignments || {} } : {}),
      active: person.id,
    };
  }
  if (path === 'logout' && method === 'POST') {
    delete workspace.sessions[token];
    return persist(workspace);
  }
  if (path === 'password' && method === 'PUT') {
    validatePassword(data.password);
    const oldHash = person.password;
    if (oldHash !== await hash(data.current, oldHash.split(':')[0])) fail('Current password is incorrect.');
    const password = await hash(data.password);
    workspace = read();
    person = signedIn(workspace, token);
    if (person.password !== oldHash) fail('Account changed. Please try again.', 409);
    person.password = password;
    revokeSessions(workspace, person.id, token);
    return persist(workspace);
  }

  const [resource, id] = path.split('/');
  if (resource === 'progress' && id && method === 'PUT') {
    const video = workspace.videos.find(video => video.id === id);
    if (!video) fail('Video not found.', 404);
    if (!video.duration) video.duration = data.duration;
    const records = workspace.progress[person.id] ||= {};
    const previous = records[id];
    const ranges = [...(previous?.ranges || []), ...data.ranges].sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [start, end] of ranges) {
      const last = merged.at(-1);
      if (last && start <= last[1] + 0.001) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    const complete = previous?.complete || (merged.length === 1 && merged[0][0] <= 0.01 &&
      merged[0][1] >= data.duration - 0.01);
    records[id] = { ...data, ranges: merged, complete };
    return persist(workspace);
  }
  canAdmin(person);
  if (path === 'assignments' && method === 'POST') {
    const { recipients, selected } = assignmentSelection(
      data, workspace.users.map(user => user.id), workspace.videos.map(video => video.id),
    );
    const assignments = workspace.assignments ||= {};
    for (const id of recipients) {
      assignments[id] = [...new Set([...(assignments[id] || []), ...selected])];
    }
    return persist(workspace);
  }
  if (resource === 'users' && id && method === 'PATCH') {
    validatePassword(data.password);
    const password = await hash(data.password);
    workspace = read();
    canAdmin(signedIn(workspace, token));
    const account = workspace.users.find(user => user.id === id);
    if (!account) fail('Account not found.', 404);
    account.password = password;
    revokeSessions(workspace, id);
    return persist(workspace);
  }
  if (resource === 'users' && (method === 'POST' || method === 'PUT')) {
    const name = data.name.trim();
    const email = data.email.trim().toLowerCase();
    if (!name || !email || !['admin', 'learner'].includes(data.role)) fail('Check the account details.');
    let password;
    if (!id || data.password) {
      validatePassword(data.password);
      password = await hash(data.password);
      workspace = read();
      canAdmin(signedIn(workspace, token));
    }
    const existing = workspace.users.find(user => user.id === id);
    if (id && !existing) fail('Account not found.', 404);
    if (workspace.users.some(user => user.email === email && user.id !== id)) fail('This email already belongs to an account.', 409);
    if (existing?.role === 'admin' && data.role !== 'admin' &&
        workspace.users.filter(user => user.role === 'admin').length === 1) fail('Keep at least one administrator.');
    const updated = { id: id || crypto.randomUUID(), name, email, role: data.role, password: password || existing.password };
    if (existing) {
      Object.assign(existing, updated);
      if (password) revokeSessions(workspace, id);
    } else workspace.users.push(updated);
    return persist(workspace);
  }
  if (resource === 'videos' && method === 'POST') {
    const { title, description, youtube, thumbnail } = videoDetails(data);
    const file = data.file;
    if (Boolean(file) === Boolean(youtube)) fail('Choose a video file or enter a valid YouTube link.');
    const id = crypto.randomUUID();
    if (file) {
      if (!videoTypes.includes(file.type) || !file.size || file.size > videoLimit) fail('Choose an MP4 or WebM file up to 32 MB.');
      await mediaFile(id, 'put', file);
    }
    workspace.videos.unshift({ id, title, description, youtube, thumbnail, uploaded: Boolean(file), cover: 0, duration: 0 });
    try {
      return persist(workspace);
    } catch (error) {
      if (file) await mediaFile(id, 'delete');
      throw error;
    }
  }
  if (resource === 'videos' && id && method === 'DELETE') {
    const uploaded = workspace.videos.some(video => video.id === id && video.uploaded);
    workspace.videos = workspace.videos.filter(video => video.id !== id);
    for (const entries of Object.values(workspace.progress)) delete entries[id];
    for (const [personId, videos] of Object.entries(workspace.assignments || {})) {
      workspace.assignments[personId] = videos.filter(videoId => videoId !== id);
    }
    const result = persist(workspace);
    if (uploaded) await mediaFile(id, 'delete');
    return result;
  }
  fail('Operation not found.', 404);
}
