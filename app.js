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
  sparkle: '<path d="M12 2c0 6-4 10-10 10 6 0 10 4 10 10 0-6 4-10 10-10-6 0-10-4-10-10Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const escape = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const samples = [
  ['digital', 'Digital security basics', 'Security', 'Spot unusual requests and keep company accounts secure.', 12],
  ['welcome', 'Welcome to the team', 'Onboarding', 'Find your footing and make the most of your first week.', 13],
  ['privacy', 'Handling sensitive information', 'Security', 'Keep employee and customer information in the right places.', 14],
  ['safety', 'Workplace safety essentials', 'Compliance', 'Recognize hazards and know how to report them.', 15],
  ['tools', 'Getting started with team tools', 'Onboarding', 'Get comfortable with your team’s everyday tools.', 16],
  ['communication', 'Communicating with care', 'Workplace', 'Share clear updates and make teamwork easier.', 17]
];
const key = 'uptrack-workspace-v1';
const categories = ['Security', 'Onboarding', 'Compliance', 'Workplace'];
function createWorkspace() {
  return {
    users: [
      { id: 'owner', name: 'Louis Anderson', email: 'louisanderson477@gmail.com', role: 'admin' },
      { id: 'learner', name: 'Jordan Lee', email: 'jordan@example.com', role: 'learner' }
    ],
    active: 'owner',
    videos: samples.map(([id, title, category, description, duration], cover) => ({
      id, title, category, description, duration, cover, url: `./videos/${id}.mp4`
    })),
    progress: {}
  };
}
let state;
try { state = JSON.parse(localStorage.getItem(key)) || createWorkspace(); }
catch { state = createWorkspace(); }
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
const toast = document.querySelector('#toast');
let timer;
let flushPlayback = null;
let filter = 'All videos';
let search = '';
let adminTab = 'progress';
const user = () => state.users.find(person => person.id === state.active) || state.users[0];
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
function save() {
  try { localStorage.setItem(key, JSON.stringify(state)); return true; }
  catch { notify('Browser storage is unavailable. Changes last until you close or reload this page.'); return false; }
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
function updateCards() {
  const visible = state.videos.filter(video => (filter === 'All videos' || video.category === filter) &&
    `${video.title} ${video.category} ${video.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  document.querySelector('#results').innerHTML = visible.length
    ? `<div class="cards">${visible.map(card).join('')}</div>`
    : '<p class="empty">No videos match your filters.</p>';
}
function library() {
  const first = state.videos.find(video => {
    const entry = record(user().id, video.id);
    return entry.ranges.length && !entry.complete;
  }) || state.videos.find(video => !record(user().id, video.id).complete) || state.videos[0];
  main.innerHTML = `<section class="hero">
    <div class="hero-art" aria-hidden="true"><span class="orbit"></span><span class="orbit"></span><span class="orbit"></span>
      <span class="hero-play">${icon('play')}</span><span class="spark one">✦</span><span class="spark two">✧</span><span class="spark three">✦</span></div>
    <div class="hero-content"><span class="eyebrow">${icon('sparkle')} Team learning hub</span>
    <h1>Learn something<br>good today.</h1><p>Watch your training videos and pick up where you left off.</p>
    ${first ? `<button class="primary" data-play="${first.id}">${icon('play')} ${record(user().id, first.id).ranges.length ? 'Continue training' : 'Start training'}</button>` : ''}</div></section>
    ${stats()}<section><div class="section-head"><h2>Video library</h2></div>
    <div class="toolbar"><div class="filters" aria-label="Video category">${['All videos', ...categories].map(category =>
      `<button class="chip" data-filter="${category}" aria-pressed="${filter === category}">${category}</button>`).join('')}</div>
    <label class="search">${icon('search')}<input type="search" aria-label="Search videos" placeholder="Search videos…" value="${escape(search)}"></label></div>
    <div id="results"></div></section>`;
  main.querySelector('input[type=search]').addEventListener('input', event => {
    search = event.target.value;
    updateCards();
  });
  updateCards();
}
function progress() {
  const started = state.videos.filter(video => record(user().id, video.id).ranges.length);
  main.innerHTML = `<header class="page-head"><div><h1>My progress</h1><p>See what you’ve watched and pick up where you left off.</p></div></header>
    ${stats()}${started.length ? `<div class="cards">${started.map(card).join('')}</div>`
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
      <td><button class="secondary" data-edit="${person.id}">Edit profile</button></td></tr>`));
  } else {
    content = table(['Name', 'Completed', 'In progress', 'Actions'], state.users.map(person => {
      const entries = state.videos.map(video => record(person.id, video.id));
      return `<tr><td>${escape(person.name)}</td><td>${entries.filter(entry => entry.complete).length} / ${entries.length}</td>
        <td>${entries.filter(entry => entry.ranges.length && !entry.complete).length}</td><td><button class="secondary" data-report="${person.id}">View details</button></td></tr>`;
    }));
  }
  main.innerHTML = `<header class="page-head"><div><h1>Admin workspace</h1><p>Manage the library, team profiles, and training progress in this browser.</p></div></header>
    <div class="toolbar"><div class="filters" aria-label="Admin section">${[['progress', 'Team progress'], ['videos', 'Manage videos'], ['people', 'People']].map(([tab, label]) =>
    `<button class="chip" data-tab="${tab}" aria-pressed="${adminTab === tab}">${label}</button>`).join('')}</div>
    ${adminTab === 'videos' ? `<button class="primary" data-add="video">${icon('plus')} Add video</button>` : ''}
    ${adminTab === 'people' ? `<button class="primary" data-add="person">${icon('plus')} Add profile</button>` : ''}</div>
    <div class="panel">${content}</div>`;
}
function render() {
  const person = user();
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
  dialog.showModal();
}
function form(title, fields, submitLabel, submit) {
  open(title, `<form class="form">${fields}<p class="error" role="alert" hidden></p><div class="actions">
    <button class="primary" type="submit">${submitLabel}</button><button class="secondary" type="button" data-close>Cancel</button></div></form>`);
  const element = dialogBody.querySelector('form');
  element.addEventListener('submit', event => {
    event.preventDefault();
    const error = submit(Object.fromEntries(new FormData(element)));
    if (error) {
      const message = element.querySelector('.error');
      message.textContent = error;
      message.hidden = false;
    } else dialog.close();
  });
}
function editPerson(person) {
  form(person ? 'Edit profile' : 'Add profile', `
    <label>Full name<input name="name" maxlength="80" value="${escape(person?.name)}" required></label>
    <label>Email<input name="email" type="email" maxlength="160" value="${escape(person?.email)}" required></label>
    <label>Role<select name="role"><option value="learner">Learner</option><option value="admin" ${person?.role === 'admin' ? 'selected' : ''}>Administrator</option></select></label>`,
    'Save profile', input => {
      const name = input.name.trim();
      const email = input.email.trim().toLowerCase();
      if (!name) return 'Enter a name.';
      if (state.users.some(other => other.id !== person?.id && other.email.toLowerCase() === email)) return 'This email already belongs to a profile.';
      if (person?.role === 'admin' && input.role !== 'admin' && state.users.filter(other => other.role === 'admin').length === 1) return 'Keep at least one administrator.';
      const updated = { id: person?.id || crypto.randomUUID(), name, email, role: input.role };
      if (person) Object.assign(person, updated);
      else state.users.push(updated);
      if (save()) notify('Profile saved.');
    });
}
function addVideo() {
  form('Add training video', `
    <label>Title<input name="title" maxlength="100" required></label>
    <label>Direct video URL<input name="url" type="url" placeholder="https://example.com/training.mp4" required></label>
    <p class="muted">Use a direct HTTPS link to a playable video file, such as MP4 or WebM.</p>
    <label>Category<select name="category">${categories.map(category => `<option>${category}</option>`).join('')}</select></label>
    <label>Description<textarea name="description" maxlength="300" rows="2" required></textarea></label>`,
    'Add video', input => {
      const url = new URL(input.url);
      if (url.protocol !== 'https:' || url.username || url.password) return 'Enter an HTTPS URL without embedded credentials.';
      if (!input.title.trim() || !input.description.trim()) return 'Enter a title and description.';
      state.videos.unshift({ id: crypto.randomUUID(), title: input.title.trim(), description: input.description.trim(),
        url: url.href, category: input.category, cover: categories.indexOf(input.category), duration: 0 });
      if (save()) notify('Video added.');
    });
}
function deleteVideo(video) {
  open('Delete video?', `<p class="muted">Remove ${escape(video.title)} and its watch history from this workspace?</p>
    <div class="actions" style="margin-top:15px"><button class="secondary danger" id="confirm-delete">Delete video</button><button class="secondary" data-close>Cancel</button></div>`);
  dialogBody.querySelector('#confirm-delete').onclick = () => {
    state.videos = state.videos.filter(item => item.id !== video.id);
    for (const entries of Object.values(state.progress)) delete entries[video.id];
    if (save()) notify('Video deleted.');
    dialog.close();
  };
}
function report(person) {
  open(`${person.name} · Training progress`, state.videos.length
    ? table(['Video', 'Status'], state.videos.map(video =>
      `<tr><td>${escape(video.title)}</td><td>${status(record(person.id, video.id))}</td></tr>`))
    : '<p class="muted">There are no videos in the library.</p>');
}
function profiles() {
  form('Switch demo profile', `<p class="muted">Try the learner and admin views using profiles stored in this browser.</p>
    <label>Profile<select name="person">${state.users.map(person =>
      `<option value="${person.id}" ${person.id === user().id ? 'selected' : ''}>${escape(person.name)} · ${person.role === 'admin' ? 'Admin' : 'Learner'}</option>`).join('')}</select></label>`,
    'Switch profile', input => {
      state.active = input.person;
      save();
    });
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
    if (!Number.isFinite(duration) || duration <= 0) return;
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
      const saved = save();
      if (saved && complete && !before.complete) notify('Training complete!');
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
  if (data.filter) {
    filter = data.filter;
    main.querySelectorAll('[data-filter]').forEach(chip => chip.setAttribute('aria-pressed', chip === button));
    updateCards();
  }
  if (user().role !== 'admin') return;
  if (data.tab) { adminTab = data.tab; render(); }
  if (data.add === 'video') addVideo();
  if (data.add === 'person') editPerson();
  if (data.edit) editPerson(state.users.find(person => person.id === data.edit));
  if (data.report) report(state.users.find(person => person.id === data.report));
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
window.addEventListener('hashchange', () => { if (dialog.open) dialog.close(); else render(); });
document.querySelector('#profile').addEventListener('click', profiles);
document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
render();
