import { categoryFromForecast, metarCategory, tafStatus } from './aviation-core.js';
import { MOCK_AVIATION } from './aviation-mock.js';

const METAR_REFRESH_MS = 30 * 60 * 1000;
const TAF_REFRESH_MS = 4 * 60 * 60 * 1000;
const REPORT_AGE_CHECK_MS = 60 * 1000;
const INTERACTION_FLOOR_MS = 5 * 60 * 1000; // client-side floor; server enforces its own
const params = new URLSearchParams(window.location.search);
const ACCESS_TOKEN = params.get('k') || '';
const MOCK = params.get('mock') === '1'; // quota-free UI preview

function endpoint(type, force) {
  const p = new URLSearchParams();
  if (type) p.set('type', type);
  if (force) p.set('force', '1');
  if (ACCESS_TOKEN) p.set('k', ACCESS_TOKEN);
  const qs = p.toString();
  return qs ? `/api/aviation?${qs}` : '/api/aviation';
}

const strip = document.getElementById('strip');
const rowsEl = document.getElementById('rows');
const errorText = document.getElementById('errorText');

// One row per station report, kept per type so METAR and TAF refresh on
// independent cadences.
let metarRows = [];
let tafRows = [];
let lastMetarFetch = 0;

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function loadType(type, { force = false } = {}) {
  strip.classList.remove('is-error');

  if (MOCK) {
    if (!type || type === 'metar') { metarRows = buildMetar({ metar: MOCK_AVIATION.metar.map(m => ({ ...m, observed: new Date().toISOString() })) }); lastMetarFetch = Date.now(); }
    if (!type || type === 'taf') { tafRows = buildTaf(MOCK_AVIATION); }
    render();
    return;
  }

  try {
    const res = await fetch(endpoint(type, force), { headers: { Accept: 'application/json' }, cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
    if (type === 'metar' || !type) { metarRows = buildMetar(body); lastMetarFetch = Date.now(); }
    if (type === 'taf' || !type) { tafRows = buildTaf(body); }
    render();
  } catch (err) {
    console.error(err);
    strip.classList.add('is-error');
    errorText.textContent = err.message || 'Unavailable';
    if (type === 'taf' && !tafRows.length) {
      tafRows = buildTaf({});
      render();
    }
  }
}

function buildMetar(body) {
  // A single row of station category pills: KPLU, KRNT, KTIW, KCLS, ...
  const stations = (Array.isArray(body.metar) ? body.metar : []).map(m => ({
    icao: m.icao || '—',
    category: metarCategory(m),
    report: m,
  }));
  return stations.length ? [{ kind: 'METAR', stations }] : [];
}

// Reevaluate age even if a network error prevents the next METAR fetch.
// Only redraw when a displayed category changes, preserving scroll otherwise.
function refreshMetarCategories() {
  let changed = false;
  for (const row of metarRows) {
    for (const station of row.stations) {
      const category = metarCategory(station.report);
      if (category !== station.category) {
        station.category = category;
        changed = true;
      }
    }
  }
  if (changed) render();
}

function buildTaf(body) {
  const reports = Array.isArray(body.taf) ? body.taf : [];
  // Keep configured stations visible even when AWC returns 204/no bulletin.
  const stations = Array.isArray(body.stations?.taf) ? body.stations.taf : ['KTCM'];
  const now = Date.now();
  return stations.map(icao => {
    const candidates = reports.filter(t => t.icao === icao);
    // Prefer a current bulletin if the provider sends overlapping periods.
    const report = candidates.find(t => tafStatus(t, now) === 'CURRENT') || candidates[0];
    const sections = Array.isArray(report?.forecast) ? report.forecast : [];
    return {
      kind: 'TAF',
      icao,
      report,
      status: tafStatus(report, now),
      periods: sections.map(sec => ({
        category: categoryFromForecast(sec),
        time: transitionTime(sec),
      })),
    };
  });
}

function refreshTafValidity() {
  let changed = false;
  for (const row of tafRows) {
    const status = tafStatus(row.report);
    if (row.status !== status) {
      row.status = status;
      changed = true;
    }
  }
  if (changed) render();
}

const TAF_STATUS_TEXT = {
  NO_FORECAST: 'No forecast',
  STALE: 'Stale forecast',
  NOT_YET_VALID: 'Forecast not yet valid',
};

// Zulu HH of a forecast section's transition (its start), e.g. "18Z".
function transitionTime(section) {
  const iso = section?.change?.period?.from;
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getUTCHours()).padStart(2, '0')}Z`;
}

function render() {
  const all = [...metarRows, ...tafRows];
  rowsEl.innerHTML = '';
  for (const s of all) {
    const row = document.createElement('div');
    row.className = 'row';

    if (s.kind === 'TAF') {
      // A horizontal timeline of category pills, one per transition, each
      // labeled with its Zulu transition time.
      const pills = s.periods.map(p =>
        `<span class="tafpill ${esc(p.category)}">${esc(p.category)}${p.time ? ` <span class="tafpill-t">${esc(p.time)}</span>` : ''}</span>`
      ).join('');
      const content = s.status === 'CURRENT' && pills ? pills
        : `<span class="raw">${esc(TAF_STATUS_TEXT[s.status] || 'No forecast')}</span>`;
      row.innerHTML = `
        <span class="icao">${esc(s.icao)}</span>
        <span class="taf-timeline">${content}</span>
      `;
    } else {
      // METAR row: one station pill (ICAO + category) per station.
      const pills = s.stations.map(st =>
        `<span class="stnpill ${esc(st.category)}"><span class="stnpill-id">${esc(st.icao)}</span> ${esc(st.category)}</span>`
      ).join('');
      row.innerHTML = `
        <span class="taf-timeline">${pills || '<span class="raw">No data</span>'}</span>
      `;
      row.addEventListener('click', () => {
        if (!MOCK && Date.now() - lastMetarFetch > INTERACTION_FLOOR_MS) {
          loadType('metar', { force: true });
        }
      });
    }
    rowsEl.appendChild(row);
  }
}

loadType('metar');
loadType('taf');
window.setInterval(() => loadType('metar'), METAR_REFRESH_MS);
window.setInterval(() => loadType('taf'), TAF_REFRESH_MS);

window.setInterval(() => {
  refreshMetarCategories();
  refreshTafValidity();
}, REPORT_AGE_CHECK_MS);

