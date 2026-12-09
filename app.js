import { apiOrigin, browserLocal } from './config.js';
import { browserRequest, browserWorkspaceKey, needsBrowserSetup } from './browser-accounts.js';
import { transcripts } from './transcripts.js';

const paths = {
  bolt: '<path d="M13 2 4 14h7l-1 8 10-12h-7z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  chart: '<path d="M4 4v16h16M8 15v-3m5 3V8m5 7V5"/>',
  shield: '<path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  play: '<path d="M8 4.8a1 1 0 0 0-1.5.85v12.7a1 1 0 0 0 1.5.85l10-6.35a1 1 0 0 0 0-1.7Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const escape = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const categories = ['Security', 'Onboarding', 'Compliance', 'Workplace'];
const sessionKey = browserLocal ? 'uptrack-browser-session' : 'uptrack-session';
let token = sessionStorage.getItem(sessionKey);
let state = null;
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
const toast = document.querySelector('#toast');
let timer;
let flushPlayback = null;
let search = '';
let adminTab = 'progress';
const user = () => state.users.find(person => person.id === state.active);
const record = (person, video) => state.progress[person]?.[video] || { ranges: [], duration: 0, resume: 0 };
const percent = entry => entry.complete ? 100 : entry.duration
  ? Math.min(99, Math.floor(100 * entry.ranges.reduce((sum, [start, end]) => sum + end - start, 0) / entry.duration)) : 0;
const status = entry => entry.complete ? 'Completed' : entry.ranges.length ? `${percent(entry)}% watched` : 'Not started';
function notify(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toast.hidden = true; }, 4200);
}
async function request(path, { method = 'GET', data, keepalive } = {}) {
  const requestToken = token;
  if (browserLocal) {
    try {
      return await browserRequest(path, { method, data, token: requestToken });
    } catch (error) {
      if (error.status === 401 && requestToken && requestToken === token) clearSession();
      if (!error.status) throw new Error('Uptrack could not access this browser’s saved workspace.');
      throw error;
    }
  }
  const headers = {};
  if (requestToken) headers.Authorization = `Bearer ${requestToken}`;
  if (data) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${apiOrigin}/api/${path}`, {
      method, headers, body: data && JSON.stringify(data), keepalive,
    });
  } catch {
    throw new Error('Uptrack could not reach the account server. Please try again.');
  }
  const content = await response.json().catch(() => null);
  if (response.status === 401 && requestToken && requestToken === token) clearSession();
  if (!content || !response.ok) {
    throw new Error(content?.error || 'The Uptrack account server is unavailable.');
  }
  return content;
}
function clearSession() {
  token = null;
  state = null;
  sessionStorage.removeItem(sessionKey);
  if (dialog.open) dialog.close();
  render();
}
async function refresh() {
  state = await request('workspace');
}
function signIn(message = '') {
  let firstRun;
  try {
    firstRun = browserLocal && needsBrowserSetup();
  } catch {
    main.innerHTML = '<section class="panel signin"><h1>Sign in to Uptrack</h1><p role="alert">Allow this site to save data in your browser, then reload.</p></section>';
    return;
  }
  const adminEmail = 'louisanderson477@gmail.com';
  main.innerHTML = `<section class="panel signin"><h1>${firstRun ? 'Set up your admin account' : 'Sign in to Uptrack'}</h1>
    <p class="muted">${firstRun ? 'Choose a password of at least 12 characters.' : 'Enter your work email and password to access training.'}</p>
    ${browserLocal ? '<p class="demo-note">Test workspace. Accounts and progress stay in this browser. Use a test password.</p>' : ''}
    <form class="form">
      <label>${firstRun ? 'Admin email' : 'Work email'}<input type="email" name="email" autocomplete="username" required maxlength="160" ${firstRun ? `value="${adminEmail}" readonly` : ''}></label>
      <label>Password<input type="password" name="password" autocomplete="${firstRun ? 'new-password' : 'current-password'}" required maxlength="128" ${firstRun ? 'minlength="12"' : ''}></label>
      ${firstRun ? '<label>Confirm password<input name="confirm" type="password" autocomplete="new-password" required maxlength="128"></label>' : ''}
      <p class="error" role="alert" ${message ? '' : 'hidden'}>${escape(message)}</p>
      <button class="primary" type="submit">${firstRun ? 'Create admin & sign in' : 'Sign in'}</button>
    </form>
    </section>`;
  const signInForm = main.querySelector('form');
  signInForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = signInForm.querySelector('button');
    submit.disabled = true;
    try {
      const { email, password, confirm } = Object.fromEntries(new FormData(signInForm));
      if (firstRun) {
        if (password !== confirm) throw new Error('The passwords do not match.');
        await request('setup', { method: 'POST', data: { password } });
      }
      ({ token } = await request('login', { method: 'POST', data: { email, password } }));
      await refresh();
      sessionStorage.setItem(sessionKey, token);
      render();
    } catch (error) {
      token = null;
      const notice = signInForm.querySelector('.error');
      notice.textContent = error.message;
      notice.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}
function durationText(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}
function meter(entry) {
  return `<div class="bar ${entry.complete ? 'done' : ''}" role="progressbar" aria-label="Video watched" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent(entry)}"><span style="width:${percent(entry)}%"></span></div>
    <div class="status ${entry.complete ? 'done' : ''}">${status(entry)}</div>`;
}
function card(video) {
  const position = `${(video.cover % 3) * 50}% ${video.cover >= 3 ? 100 : 0}%`;
  return `<article class="card">
    <button class="cover" style="--position:${position}" data-play="${video.id}" aria-label="Watch ${escape(video.title)}">
    <span class="play">${icon('play')}</span>${video.duration ? `<span class="duration">${durationText(video.duration)}</span>` : ''}</button>
    <div class="card-body"><span class="category">${escape(video.category)}</span><h3>${escape(video.title)}</h3>
    <p>${escape(video.description)}</p>${meter(record(user().id, video.id))}</div></article>`;
}
function stats() {
  const entries = state.videos.map(video => record(user().id, video.id));
  return `<div class="stats">${[
    ['grid', state.videos.length, 'Total videos'],
    ['clock', entries.filter(entry => entry.ranges.length && !entry.complete).length, 'In progress'],
    ['check', entries.filter(entry => entry.complete).length, 'Completed']
  ].map(([glyph, value, label]) => `<div class="stat"><span class="stat-icon">${icon(glyph)}</span><div><strong>${value}</strong><small>${label}</small></div></div>`).join('')}</div>`;
}
function updateList() {
  const query = search.trim().toLowerCase();
  const visible = state.videos.filter(video =>
    `${video.title} ${video.category} ${video.description}`.toLowerCase().includes(query));
  document.querySelector('#results').innerHTML = visible.length
    ? `<div class="video-list">${visible.map(card).join('')}</div>`
    : `<p class="empty">${query ? 'No videos match your search.' : 'The video library is empty.'}</p>`;
}
function requiredVideos() {
  const required = new Set(state.required);
  const videos = state.videos.filter(video => required.has(video.id));
  return videos.length
    ? `<div class="video-list">${videos.map(card).join('')}</div>`
    : '<p class="empty">No required videos assigned yet.</p>';
}
function library() {
  main.innerHTML = `${stats()}
    <section class="library-section" aria-labelledby="required-title">
      <div class="section-head"><h2 id="required-title">Required</h2></div>
      <div id="required-videos">${requiredVideos()}</div>
    </section>
    <section class="library-section" aria-labelledby="library-title">
    <div class="section-head"><h1 id="library-title">Video library</h1>
    <label class="search">${icon('search')}<input type="search" aria-label="Search videos" placeholder="Search videos…" value="${escape(search)}"></label></div>
    <div id="results"></div></section>`;
  main.querySelector('input[type=search]').addEventListener('input', event => {
    search = event.target.value;
    updateList();
  });
  updateList();
}
function progress() {
  const started = state.videos.filter(video => record(user().id, video.id).ranges.length);
  main.innerHTML = `<header class="page-head"><div><h1>My progress</h1><p>See what you’ve watched and pick up where you left off.</p></div></header>
    ${stats()}${started.length ? `<div class="video-list">${started.map(card).join('')}</div>`
      : '<div class="empty">You haven’t started a video yet. <a class="secondary" href="#library">Browse the library</a></div>'}`;
}
function table(columns, rows) {
  return `<div class="table-wrap"><table><thead><tr>${columns.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function admin() {
  let content;
  if (adminTab === 'videos') {
    content = state.videos.length ? table(['Title', 'Category', 'Actions'], state.videos.map(video =>
      `<tr><td>${escape(video.title)}</td><td>${escape(video.category)}</td><td><div class="actions">
      <button class="secondary" data-delete="${video.id}">Delete</button></div></td></tr>`)) : '<p class="muted">The library is empty.</p>';
  } else if (adminTab === 'people') {
    content = table(['Name', 'Email', 'Role', 'Actions'], state.users.map(person =>
      `<tr><td>${escape(person.name)}</td><td>${escape(person.email)}</td><td><span class="badge">${person.role === 'admin' ? 'Administrator' : 'Learner'}</span></td>
      <td><button class="secondary" data-edit="${person.id}">Edit account</button></td></tr>`));
  } else {
    content = table(['Name', 'Completed', 'In progress', 'Actions'], state.users.map(person => {
      const entries = state.videos.map(video => record(person.id, video.id));
      return `<tr><td>${escape(person.name)}</td><td>${entries.filter(entry => entry.complete).length} / ${entries.length}</td>
        <td>${entries.filter(entry => entry.ranges.length && !entry.complete).length}</td><td><button class="secondary" data-report="${person.id}">View details</button></td></tr>`;
    }));
  }
  main.innerHTML = `<header class="page-head"><div><h1>Admin workspace</h1><p>Assign required videos, manage accounts, and review training progress.</p></div></header>
    <div class="toolbar"><div class="filters" aria-label="Admin section">${[['progress', 'Team progress'], ['videos', 'Manage videos'], ['people', 'People']].map(([tab, label]) =>
    `<button class="chip" data-tab="${tab}" aria-pressed="${adminTab === tab}">${label}</button>`).join('')}</div>
    <div class="actions">
    <button class="secondary" data-assign ${state.videos.length ? '' : 'disabled'}>Make required</button>
    ${adminTab === 'videos' ? `<button class="primary" data-add="video">${icon('plus')} Add video</button>` : ''}
    ${adminTab === 'people' ? `<button class="primary" data-add="person">${icon('plus')} Add account</button>` : ''}</div></div>
    <div class="panel">${content}</div>`;
}
function render() {
  const person = state && user();
  document.querySelector('.top nav').hidden = !person;
  document.querySelector('#profile').hidden = !person;
  if (!person) {
    signIn();
    return;
  }
  document.querySelector('#initials').textContent = person.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  document.querySelector('#profile-name').textContent = person.name;
  document.querySelector('#admin-link').hidden = person.role !== 'admin';
  let page = location.hash.slice(1);
  if (!['library', 'progress', 'admin'].includes(page) || (page === 'admin' && person.role !== 'admin')) page = 'library';
  document.querySelectorAll('nav a').forEach(link => {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  ({library, progress, admin})[page]();
}
function open(title, content, player = false) {
  dialog.classList.toggle('player', player);
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialogBody.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2><button class="close" data-close aria-label="Close">×</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}
function form(title, fields, submitLabel, submit) {
  open(title, `<form class="form">${fields}<p class="error" role="alert" hidden></p><div class="actions">
    <button class="primary" type="submit">${submitLabel}</button><button class="secondary" type="button" data-close>Cancel</button></div></form>`);
  const element = dialogBody.querySelector('form');
  element.addEventListener('submit', async event => {
    event.preventDefault();
    const button = element.querySelector('[type=submit]');
    button.disabled = true;
    try {
      const data = new FormData(element);
      await submit(Object.fromEntries(data), data);
      if (dialogBody.contains(element)) dialog.close();
    } catch (error) {
      const message = element.querySelector('.error');
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}
function editPerson(person) {
  form(person ? 'Edit account' : 'Add account', `
    <label>Full name<input name="name" maxlength="80" value="${escape(person?.name)}" required></label>
    <label>Email<input name="email" type="email" maxlength="160" value="${escape(person?.email)}" required></label>
    <label>Role<select name="role"><option value="learner">Learner</option><option value="admin" ${person?.role === 'admin' ? 'selected' : ''}>Administrator</option></select></label>
    <label>${person ? 'New password (optional)' : 'Initial password'}<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" ${person ? '' : 'required'}></label>
    <p class="muted">Use at least 12 characters. Employees can change their password after signing in.</p>`,
    'Save account', async data => {
      await request(person ? `users/${person.id}` : 'users', { method: person ? 'PUT' : 'POST', data });
      if (person?.id === state.active && data.password) clearSession();
      else await refresh();
      notify('Account saved.');
    });
}
function makeRequired() {
  form('Make required', `
    <fieldset class="assignment-group"><legend>People</legend>
      <label class="assignment-all"><input type="checkbox" name="all"> Select all people</label>
      <div class="assignment-options">${state.users.map(person => `
        <label><input type="checkbox" name="people" value="${person.id}">
          <span>${escape(person.name)} <small>${escape(person.email)}</small></span></label>`).join('')}
      </div>
    </fieldset>
    <fieldset class="assignment-group"><legend>Videos</legend>
      <div class="assignment-options">${state.videos.map(video => `
        <label><input type="checkbox" name="videos" value="${video.id}"> ${escape(video.title)}</label>`).join('')}
      </div>
    </fieldset>`, 'Send', async (_fields, data) => {
      const people = data.getAll('people');
      const videos = data.getAll('videos');
      if (!people.length || !videos.length) throw new Error('Select at least one person and one video.');
      await request('assignments', { method: 'POST', data: { all: data.has('all'), people, videos } });
      await refresh();
      notify('Required videos assigned.');
    });
  const selectAll = dialogBody.querySelector('[name=all]');
  const people = [...dialogBody.querySelectorAll('[name=people]')];
  selectAll.addEventListener('change', () => {
    for (const checkbox of people) checkbox.checked = selectAll.checked;
  });
  for (const checkbox of people) {
    checkbox.addEventListener('change', () => {
      const count = people.filter(input => input.checked).length;
      selectAll.checked = count === people.length;
      selectAll.indeterminate = count > 0 && count < people.length;
    });
  }
}
function addVideo() {
  form('Add training video', `
    <label>Title<input name="title" maxlength="100" required></label>
    <label>Direct video URL<input name="url" type="url" placeholder="https://example.com/training.mp4" required></label>
    <p class="muted">Use a direct HTTPS link to a playable video file, such as MP4 or WebM.</p>
    <label>Category<select name="category">${categories.map(category => `<option>${category}</option>`).join('')}</select></label>
    <label>Description<textarea name="description" maxlength="300" rows="2" required></textarea></label>`,
    'Add video', async data => {
      await request('videos', { method: 'POST', data });
      await refresh();
      notify('Video added.');
    });
}
function deleteVideo(video) {
  open('Delete video?', `<p class="muted">Remove ${escape(video.title)} and its watch history and assignments from this workspace?</p>
    <div class="actions" style="margin-top:15px"><button class="secondary danger" id="confirm-delete">Delete video</button><button class="secondary" data-close>Cancel</button></div>`);
  dialogBody.querySelector('#confirm-delete').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await request(`videos/${video.id}`, { method: 'DELETE' });
      await refresh();
      notify('Video deleted.');
      if (button.isConnected) dialog.close();
    } catch (error) {
      notify(error.message);
    } finally {
      button.disabled = false;
    }
  };
}
function report(person) {
  open(`${person.name} · Training progress`, state.videos.length
    ? table(['Video', 'Status'], state.videos.map(video =>
      `<tr><td>${escape(video.title)}</td><td>${status(record(person.id, video.id))}</td></tr>`))
    : '<p class="muted">There are no videos in the library.</p>');
}
function account() {
  open('Your account', `<p class="muted">${escape(user().email)}</p>
    <div class="actions account-actions"><button class="secondary" id="change-password">Change password</button>
    <button class="secondary" id="sign-out">Sign out</button></div>`);
  dialogBody.querySelector('#change-password').onclick = () => {
    // Replace the account dialog without waiting for its close event.
    form('Change password', `<label>Current password<input name="current" type="password" autocomplete="current-password" maxlength="128" required></label>
      <label>New password<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label>
      <p class="muted">Use at least 12 characters.</p>`, 'Change password', async data => {
      await request('password', { method: 'PUT', data });
      notify('Password changed.');
    });
  };
  dialogBody.querySelector('#sign-out').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await request('logout', { method: 'POST' });
      clearSession();
    } catch (error) {
      if (token) notify(error.message);
    } finally {
      button.disabled = false;
    }
  };
}
function mergeRanges(ranges, played, duration) {
  const combined = [...ranges];
  for (let index = 0; index < played.length; index++) {
    combined.push([played.start(index), Math.min(duration, played.end(index))]);
  }
  combined.sort((left, right) => left[0] - right[0]);
  const merged = [];
  for (const [start, end] of combined) {
    if (end <= start) continue;
    const last = merged.at(-1);
    if (last && start <= last[1] + 0.001) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
function play(video) {
  const person = user().id;
  const previous = record(person, video.id);
  const lesson = Object.hasOwn(transcripts, video.id) ? transcripts[video.id] : null;
  open(video.title, `<video controls playsinline preload="metadata" src="${escape(video.url)}" ${lesson ? `aria-describedby="transcript"` : ''}></video>
    <p class="muted" style="margin-top:10px">${escape(video.description)}</p>
    <p class="error" id="video-error" role="alert" hidden></p><div id="watch-meter">${meter(previous)}</div>
    ${lesson ? `<details id="transcript"><summary>Lesson transcript</summary><ol>${lesson.map(line => `<li>${escape(line)}</li>`).join('')}</ol></details>` : ''}`, true);
  const player = dialogBody.querySelector('video');
  const watchMeter = dialogBody.querySelector('#watch-meter');
  const error = dialogBody.querySelector('#video-error');
  player.addEventListener('error', () => {
    error.textContent = 'This video could not be played. Check that the link opens a supported video file.';
    error.hidden = false;
  });
  player.addEventListener('loadedmetadata', () => {
    if (!Number.isFinite(player.duration) || !player.duration) {
      error.textContent = 'Progress tracking requires a video with a fixed duration.';
      error.hidden = false;
    } else if (!previous.complete && previous.ranges.length && previous.resume < player.duration - 0.25) {
      const firstGap = previous.ranges[0][0] > 0.01 ? 0 : previous.ranges[0][1];
      player.currentTime = Math.max(0, Math.min(previous.resume, firstGap) - 0.2);
    }
  });
  let lastSaved = 0;
  const persist = (force = false) => {
    const duration = player.duration;
    if (!state || !token || !Number.isFinite(duration) || duration <= 0) return;
    const before = record(person, video.id);
    const ranges = mergeRanges(before.ranges, player.played, duration);
    if (!ranges.length) return;
    const complete = before.complete || (ranges.length === 1 && ranges[0][0] <= 0.01 && ranges[0][1] >= duration - 0.01);
    const entry = { ranges, duration, complete, resume: player.currentTime };
    (state.progress[person] ||= {})[video.id] = entry;
    video.duration = duration;
    watchMeter.innerHTML = meter(entry);
    if (force || complete !== before.complete || Date.now() - lastSaved >= 2000) {
      lastSaved = Date.now();
      request(`progress/${video.id}`, { method: 'PUT', data: entry, keepalive: force })
        .then(() => {
          if (complete && !before.complete) notify('Training complete!');
        })
        .catch(error => {
          lastSaved = 0;
          if (token) notify(error.message);
        });
    }
  };
  player.addEventListener('timeupdate', () => persist());
  player.addEventListener('pause', () => persist(true));
  player.addEventListener('ended', () => persist(true));
  flushPlayback = () => { player.pause(); persist(true); };
}
main.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.play) return play(state.videos.find(video => video.id === data.play));
  if (!state || user().role !== 'admin') return;
  if ('assign' in data) makeRequired();
  if (data.tab) { adminTab = data.tab; render(); }
  if (data.add === 'video') addVideo();
  if (data.add === 'person') editPerson();
  if (data.edit) editPerson(state.users.find(person => person.id === data.edit));
  if (data.report) {
    refresh().then(() => {
      const person = state?.users.find(item => item.id === data.report);
      if (person && user().role === 'admin' && location.hash === '#admin' && !dialog.open) report(person);
    }).catch(error => { if (token) notify(error.message); });
  }
  if (data.delete) deleteVideo(state.videos.find(video => video.id === data.delete));
});
dialog.addEventListener('click', event => {
  if (event.target.closest('[data-close]')) dialog.close();
});
dialog.addEventListener('close', () => {
  flushPlayback?.();
  flushPlayback = null;
  render();
});
window.addEventListener('pagehide', () => flushPlayback?.());
window.addEventListener('hashchange', () => {
  if (dialog.open) dialog.close();
  else render();
  if (location.hash === '#admin' && state && user().role === 'admin') {
    refresh().then(() => { if (location.hash === '#admin' && !dialog.open) render(); })
      .catch(error => { if (token) notify(error.message); });
  }
});
document.querySelector('#profile').addEventListener('click', account);
document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
async function refreshRequired() {
  const recipient = state?.active;
  if (!recipient || dialog.open || !document.querySelector('#required-videos')) return;
  try {
    const updated = await request('workspace');
    const container = document.querySelector('#required-videos');
    if (state?.active !== recipient || dialog.open || !container) return;
    if (JSON.stringify(state.required) === JSON.stringify(updated.required)) return;
    state.required = updated.required;
    state.videos = updated.videos;
    container.innerHTML = requiredVideos();
    updateList();
  } catch {
    // The current library remains usable if a background refresh fails.
  }
}
window.addEventListener('focus', refreshRequired);
window.addEventListener('storage', event => {
  if (browserLocal && event.key === browserWorkspaceKey) refreshRequired();
});
if (token) {
  main.innerHTML = '<p class="muted" role="status">Loading your workspace…</p>';
  refresh().then(render).catch(error => {
    clearSession();
    signIn(error.message);
  });
} else {
  render();
}
