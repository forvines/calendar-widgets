import { config } from './config.js';
import { loadCalendarData } from './calendar-data.js';
import { createCalendarState } from './state.js';
import { renderCalendarFilters } from './calendar-filters.js';
import { createMonthAccordion } from './rolling-calendar.js';
import { createEventPopup } from './event-popup.js';
import { installIdleFade } from './idle-fade.js';

const status = document.querySelector('#calendarStatus');
const retryButton = document.querySelector('#calendarRetry');
const content = document.querySelector('#calendarContent');
const reloadButton = document.querySelector('#reloadButton');
const notice = document.querySelector('#calendarNotice');
const accordion = document.querySelector('#monthAccordion');

// How often the calendar silently re-fetches from the backend so edits made in
// Google Calendar appear on a passive wall display without manual interaction.
const AUTO_REFRESH_MINUTES = 10;

let currentPopup = null;
let currentMonth = null; // live accordion instance, so reloads can replace it
let currentState = null;
let currentCalendarIds = new Set();
let latestRequest = 0;
let openCalendarId = null;

// Fade the calendar toward the background photo after inactivity. On going idle,
// snap the accordion to the current week so the idle view always shows the week
// containing today (the idle CSS isolates and bottom-anchors that week).
installIdleFade(document.querySelector('#app'), config.idle, {
  onIdle: () => { if (currentMonth) currentMonth.goToToday(); },
});

retryButton.addEventListener('click', () => start());
if (reloadButton) reloadButton.addEventListener('click', () => start({ isReload: true }));
start();
window.setInterval(() => start({ isReload: true, silent: true }), AUTO_REFRESH_MINUTES * 60 * 1000);

async function start({ isReload = false, silent = false } = {}) {
  const request = ++latestRequest;
  // On the first load (and non-silent reloads) show the loading state. A silent
  // auto-refresh keeps the current view up while fetching so the display does
  // not flash.
  if (!silent) setLoadState('loading', isReload ? 'Reloading…' : 'Loading calendars…');
  if (reloadButton) reloadButton.classList.add('is-busy');
  try {
    const data = await loadCalendarData();
    if (request !== latestRequest) return;
    initializeCalendar(data);
    setLoadState('ready', '');
    setSampleDataFlag(data.source === 'mock');
  } catch (error) {
    if (request !== latestRequest) return;
    console.error('Calendar initialization failed:', error);
    // A failed silent refresh leaves the existing view in place rather than
    // replacing it with an error screen.
    if (!silent) setLoadState('error', error.message || 'Calendar data could not be loaded.');
    else if (!content.hidden) setNotice(
      currentMonth ? 'refresh-failed' : 'unavailable',
      currentMonth ? 'Calendar refresh failed · displayed events may be out of date'
        : 'Calendar schedules unavailable · refresh failed',
    );
  } finally {
    if (request === latestRequest && reloadButton) reloadButton.classList.remove('is-busy');
  }
}

function initializeCalendar(data) {
  const calendars = applyCalendarOverrides(data.calendars, config.calendarOverrides);
  const events = data.events;
  const failedIds = new Set(data.failedCalendarIds || []);
  const allUnavailable = calendars.length > 0 && calendars.every(c => failedIds.has(c.id));
  const ids = new Set(calendars.map(c => c.id));
  // Keep choices in memory across a refresh of the same calendar list, even
  // when DAKboard's storage is unavailable; failure is not a visibility change.
  if (!currentState || ids.size !== currentCalendarIds.size
    || [...ids].some(id => !currentCalendarIds.has(id))) {
    currentState = createCalendarState(calendars);
  }
  currentCalendarIds = ids;
  const state = currentState;

  // Replace any prior instance so failed calendars' old event details are not
  // retained. In an all-failed response, show no empty-looking schedule.
  if (currentMonth && typeof currentMonth.destroy === 'function') currentMonth.destroy();
  currentMonth = null;
  currentPopup?.destroy();
  currentPopup = null;
  if (allUnavailable || (openCalendarId && (failedIds.has(openCalendarId) || !ids.has(openCalendarId)))) {
    document.querySelector('#eventOverlay').hidden = true;
    openCalendarId = null;
  }
  accordion.hidden = allUnavailable;
  if (!allUnavailable) {
    const popup = currentPopup = createEventPopup({
      overlay: document.querySelector('#eventOverlay'),
      closeButton: document.querySelector('#eventClose'),
      calendars,
    });
    currentMonth = createMonthAccordion({
      container: accordion,
      events,
      calendars,
      visibleIds: state.getVisibleIds(),
      config,
      onEventClick: event => { openCalendarId = event.calendarId; popup.open(event); },
    });
  }

  renderCalendarFilters(
    document.querySelector('#calendarFilters'),
    calendars,
    state,
    visibleIds => currentMonth?.setVisibleCalendars(visibleIds),
    failedIds,
  );
  if (allUnavailable) {
    setNotice('unavailable', 'Calendar schedules unavailable · no calendars could refresh');
  } else if (data.partial || failedIds.size) {
    const count = failedIds.size;
    setNotice('partial', count ? `${count} ${count === 1 ? 'calendar' : 'calendars'} couldn’t refresh`
      : 'Some calendars couldn’t refresh');
  } else {
    setNotice('', '');
  }
}

function setNotice(state, message) {
  notice.dataset.state = state;
  notice.textContent = message;
  notice.hidden = !message;
}

function setLoadState(state, message) {
  status.dataset.state = state;
  status.querySelector('.calendar-status-message').textContent = message;
  retryButton.hidden = state !== 'error';
  status.hidden = state === 'ready';
  content.hidden = state !== 'ready';
}

function setSampleDataFlag(isMock) {
  const badge = document.querySelector('#sampleDataBadge');
  if (badge) badge.hidden = !isMock;
}

function applyCalendarOverrides(sourceCalendars, overrides) {
  return sourceCalendars
    .map(calendar => ({
      ...calendar,
      ...(overrides[calendar.id] || {}),
    }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

