let api;

function youtubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (api) return api;
  api = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => failed(), 12000);
    function failed() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('YouTube could not load. Check your connection or try again.'));
    }
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      resolve(window.YT);
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = failed;
    document.head.append(script);
  }).catch(error => {
    api = null;
    throw error;
  });
  return api;
}

export function playYouTube(container, video, resume, save, showError) {
  let closed = false;
  let player;
  let interval;
  let last;
  const ranges = [];

  function observe(force = false, ended = false) {
    if (!player?.getCurrentTime) return;
    const duration = player.getDuration();
    const time = player.getCurrentTime();
    if (!duration || !Number.isFinite(time)) return;
    const now = performance.now();
    const playing = player.getPlayerState() === 1;
    if (last && (playing || force)) {
      const elapsed = (now - last.now) / 1000;
      const delta = time - last.time;
      if (elapsed <= 1.5 && delta > 0 && delta <= elapsed * last.rate + 0.08) {
        const start = last.time < 0.15 ? 0 : last.time;
        const end = ended && duration - time < 0.03 ? duration : Math.min(time, duration);
        if (end > start) {
          const range = ranges.at(-1);
          if (range && start >= range[0] && start <= range[1] + 0.001) range[1] = Math.max(range[1], end);
          else ranges.push([start, end]);
        }
      }
    }
    last = playing ? { time, now, rate: player.getPlaybackRate() } : null;
    if (ranges.length) save(duration, time, ranges, force);
  }

  youtubeApi().then(YT => {
    if (closed) return;
    const iframe = document.createElement('iframe');
    const params = new URLSearchParams({ enablejsapi: '1', origin: location.origin, playsinline: '1' });
    if (resume > 1) params.set('start', Math.floor(resume));
    iframe.src = `https://www.youtube-nocookie.com/embed/${video.youtube}?${params}`;
    iframe.title = video.title;
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    container.replaceChildren(iframe);
    player = new YT.Player(iframe, {
      events: {
        onReady: () => { interval = setInterval(() => observe(), 250); },
        onStateChange: event => {
          if (event.data === 1) observe();
          else if ([0, 2, 3].includes(event.data)) observe(true, event.data === 0);
          else last = null;
        },
        onError: () => {
          clearInterval(interval);
          last = null;
          showError('This YouTube video could not be played. Check that it is available and allows embedding.');
        },
      },
    });
  }).catch(error => { if (!closed) showError(error.message); });
  return () => {
    closed = true;
    clearInterval(interval);
    observe(true);
    player?.destroy();
  };
}
