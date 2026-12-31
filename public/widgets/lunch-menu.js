const params = new URLSearchParams(window.location.search);
const DATA_URL = params.get('data') || '../data/lunch-menu.json';
const TZ = 'America/Los_Angeles';
const MINUTE = 60 * 1000;
const REFRESH_INTERVAL = 6 * 60 * MINUTE;

let menuData = null;
let loadFailed = false;
let renderedDateKey = '';

const widget = document.getElementById('widget');
const status = document.getElementById('status');
const todayDate = document.getElementById('todayDate');
const tomorrowDate = document.getElementById('tomorrowDate');
const todayMeal = document.getElementById('todayMeal');
const tomorrowMeal = document.getElementById('tomorrowMeal');

function localDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = type => parts.find(p => p.type === type)?.value;
  return { year: get('year'), month: get('month'), day: get('day') };
}

function keyFromParts(parts) {
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(parts, days) {
  const d = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days, 12));
  return {
    year: String(d.getUTCFullYear()),
    month: String(d.getUTCMonth() + 1).padStart(2, '0'),
    day: String(d.getUTCDate()).padStart(2, '0'),
  };
}

function displayDate(parts) {
  const d = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

function setMeal(el, value, emptyText = 'No lunch listed') {
  const text = String(value || '').trim();
  el.textContent = text || emptyText;
  el.classList.toggle('empty', !text);
}

function monthKey(parts) {
  return `${parts.year}-${parts.month}`;
}

function monthName(parts) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
  }).format(new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, 1)));
}

function setStatus(message = '', isError = false) {
  widget.classList.toggle('is-error', isError);
  status.classList.toggle('visible', Boolean(message));
  status.textContent = message;
}

function render(today = localDateParts()) {
  renderedDateKey = keyFromParts(today);
  const tomorrow = addDays(today, 1);
  todayDate.textContent = displayDate(today);
  tomorrowDate.textContent = displayDate(tomorrow);

  if (loadFailed) {
    setMeal(todayMeal, 'Menu unavailable');
    setMeal(tomorrowMeal, 'Menu unavailable');
    setStatus('Could not load lunch menu data.', true);
    return;
  }

  if (!menuData) {
    setMeal(todayMeal, '', 'Loading…');
    setMeal(tomorrowMeal, '', 'Loading…');
    setStatus();
    return;
  }

  const days = menuData.days && typeof menuData.days === 'object' ? menuData.days : {};
  const sourceMonth = typeof menuData.menuMonth === 'string' ? menuData.menuMonth : '';
  const missingMonths = new Set();

  function renderMeal(el, parts) {
    const value = days[keyFromParts(parts)];
    if (!String(value || '').trim() && sourceMonth && sourceMonth < monthKey(parts)) {
      const name = monthName(parts);
      missingMonths.add(name);
      setMeal(el, value, `${name} menu unavailable`);
    } else {
      setMeal(el, value);
    }
  }

  renderMeal(todayMeal, today);
  renderMeal(tomorrowMeal, tomorrow);
  if (missingMonths.size) {
    setStatus(`Menu data is still ${sourceMonth}; missing ${[...missingMonths].join(' / ')} menu.`, true);
    return;
  }

  const updated = menuData.updatedAt ? new Date(menuData.updatedAt) : null;
  if (updated && !Number.isNaN(updated.getTime())) {
    setStatus(`Menu refreshed ${new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(updated)}`);
  } else if (!Object.keys(days).length) {
    setStatus('Menu data has not been imported yet.');
  } else {
    setStatus();
  }
}

function renderIfDayChanged() {
  const today = localDateParts();
  if (keyFromParts(today) !== renderedDateKey) render(today);
}

// Align with minute boundaries so midnight updates without fetching again.
// Re-check the Pacific date instead of assuming a 24-hour day across DST.
function scheduleDateCheck() {
  window.setTimeout(() => {
    renderIfDayChanged();
    scheduleDateCheck();
  }, MINUTE - Date.now() % MINUTE);
}

async function load() {
  try {
    const res = await fetch(`${DATA_URL}?v=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid lunch menu data');
    menuData = data;
    loadFailed = false;
  } catch (err) {
    console.error(err);
    loadFailed = true;
  }
  // Use the current date when the request finishes, including across midnight.
  render();
}

render();
load();
scheduleDateCheck();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') renderIfDayChanged();
});
window.addEventListener('pageshow', renderIfDayChanged);
window.setInterval(load, REFRESH_INTERVAL);
