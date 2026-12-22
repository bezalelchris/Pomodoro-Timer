const DEFAULT_MINUTES = { focus: 25, short: 5, long: 15 };
const MODES = {
  focus: { minutes: 25, label: 'Time to focus', done: 'Focus session done. Take a break.' },
  short: { minutes: 5, label: 'Short break', done: 'Break over. Back to it.' },
  long: { minutes: 15, label: 'Long break', done: 'Long break over. New round.' },
};
const SESSIONS_PER_ROUND = 4;
const STORE_KEY = 'pomodoro';
const CIRCUMFERENCE = 2 * Math.PI * 90;

const timeEl = document.getElementById('time');
const statusEl = document.getElementById('status');
const progressEl = document.getElementById('progress');
const toggleBtn = document.getElementById('toggle');
const resetBtn = document.getElementById('reset');
const skipBtn = document.getElementById('skip');
const dotsEl = document.getElementById('dots');
const countEl = document.getElementById('session-count');
const tabs = document.querySelectorAll('.modes button');
const lengthInputs = document.querySelectorAll('[data-length]');
const notifyInput = document.getElementById('notify');

function dayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function validMinutes(n) {
  return Number.isInteger(n) && n >= 1 && n <= 180;
}

function loadSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || {};
  } catch {
    return {};
  }
}

const saved = loadSaved();
for (const m of Object.keys(MODES)) {
  if (validMinutes(saved.minutes?.[m])) MODES[m].minutes = saved.minutes[m];
}

let mode = 'focus';
let remaining = MODES.focus.minutes * 60; // seconds
let endsAt = null; // timestamp while running, so the timer doesn't drift when the tab is in the background
let tick = null;
let day = dayKey();
let completedFocus = saved.day === day && Number.isInteger(saved.completed) ? saved.completed : 0; // finished today
let notify = saved.notify === true && 'Notification' in window && Notification.permission === 'granted';

progressEl.style.strokeDasharray = CIRCUMFERENCE;

function save() {
  try {
    const minutes = Object.fromEntries(Object.entries(MODES).map(([m, v]) => [m, v.minutes]));
    localStorage.setItem(STORE_KEY, JSON.stringify({ day, completed: completedFocus, minutes, notify }));
  } catch {
    // Storage can be unavailable (private mode); the timer still works for this visit.
  }
}

// The count is "today", so start over when the date changes while the page is open.
function rollDay() {
  if (day === dayKey()) return;
  day = dayKey();
  completedFocus = 0;
  save();
}

function format(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function render() {
  const total = MODES[mode].minutes * 60;
  timeEl.textContent = format(remaining);
  progressEl.style.strokeDashoffset = CIRCUMFERENCE * (1 - Math.min(1, remaining / total));
  document.title = endsAt ? `${format(remaining)} · ${MODES[mode].label}` : 'Pomodoro Timer';
  toggleBtn.textContent = endsAt ? 'Pause' : remaining < total ? 'Resume' : 'Start';

  const inRound = completedFocus % SESSIONS_PER_ROUND;
  dotsEl.innerHTML = '';
  for (let i = 0; i < SESSIONS_PER_ROUND; i++) {
    const li = document.createElement('li');
    if (i < inRound || (inRound === 0 && completedFocus > 0 && mode === 'long')) li.className = 'done';
    dotsEl.appendChild(li);
  }
  countEl.textContent = completedFocus
    ? `${completedFocus} focus session${completedFocus === 1 ? '' : 's'} today`
    : 'Four focus sessions, then a long break';
}

function setMode(next, { keepStatus = false } = {}) {
  stop();
  mode = next;
  remaining = MODES[mode].minutes * 60;
  document.body.dataset.mode = mode;
  tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.mode === mode)));
  if (!keepStatus) statusEl.textContent = MODES[mode].label;
  render();
}

function start() {
  endsAt = Date.now() + remaining * 1000;
  statusEl.textContent = MODES[mode].label;
  tick = setInterval(() => {
    remaining = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
    render();
    if (remaining === 0) complete();
  }, 250);
  render();
}

function stop() {
  clearInterval(tick);
  tick = null;
  endsAt = null;
}

function toggle() {
  if (endsAt) {
    stop();
    render();
  } else {
    start();
  }
}

function nextMode() {
  if (mode !== 'focus') return 'focus';
  return completedFocus % SESSIONS_PER_ROUND === 0 ? 'long' : 'short';
}

function complete() {
  const finished = mode;
  stop();
  rollDay();
  if (finished === 'focus') completedFocus++;
  save();
  chime();
  if (notify) new Notification('Pomodoro Timer', { body: MODES[finished].done });
  setMode(nextMode(), { keepStatus: true });
  statusEl.textContent = MODES[finished].done;
}

function skip() {
  // A skipped focus session wasn't finished, so it doesn't count and doesn't earn the long break.
  setMode(mode === 'focus' ? 'short' : 'focus');
}

// Short two-note chime with the Web Audio API (no sound files needed).
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = 'sine';
      const t = ctx.currentTime + i * 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  } catch {
    // Audio isn't available; the color change and status text still signal the switch.
  }
}

toggleBtn.addEventListener('click', toggle);
resetBtn.addEventListener('click', () => setMode(mode));
skipBtn.addEventListener('click', skip);
tabs.forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));

lengthInputs.forEach((input) => {
  const m = input.dataset.length;
  input.value = MODES[m].minutes;
  input.addEventListener('change', () => {
    const minutes = Number(input.value);
    if (!validMinutes(minutes)) {
      input.value = MODES[m].minutes;
      return;
    }
    const untouched = !endsAt && remaining === MODES[m].minutes * 60;
    MODES[m].minutes = minutes;
    save();
    // Don't disturb a session in progress; the new length applies from the next one.
    if (m === mode && untouched) setMode(mode);
  });
});

document.getElementById('defaults').addEventListener('click', () => {
  lengthInputs.forEach((input) => {
    input.value = DEFAULT_MINUTES[input.dataset.length];
    input.dispatchEvent(new Event('change'));
  });
});

notifyInput.checked = notify;
notifyInput.disabled = !('Notification' in window);
notifyInput.addEventListener('change', async () => {
  notify = notifyInput.checked && (await Notification.requestPermission()) === 'granted';
  notifyInput.checked = notify;
  document.getElementById('notify-hint').hidden = Notification.permission !== 'denied';
  save();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { rollDay(); render(); }
});

document.addEventListener('keydown', (e) => {
  // Leave browser shortcuts (Ctrl+N, Ctrl+R) and typing in the settings alone.
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input, summary')) return;
  if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key.toLowerCase() === 'r') setMode(mode);
  else if (e.key.toLowerCase() === 'n') skip();
});

render();
