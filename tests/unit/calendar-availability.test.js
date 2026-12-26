import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCalendarData } from '../../worker/google-calendar.js';
import { loadCalendarData } from '../../public/src/calendar-data.js';

const calendars = [
  { id: 'a', name: 'Calendar A', color: '#abcdef', defaultVisible: true },
  { id: 'b', name: 'Calendar B', color: '#fedcba', defaultVisible: true },
];
const events = calendars.map(c => ({ id: `${c.id}:1`, calendarId: c.id, start: '2026-12-25T12:00:00Z' }));
const range = { start: new Date('2026-12-24'), end: new Date('2026-12-30') };
const env = { GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_REFRESH_TOKEN: 'test' };

describe('worker-to-client calendar completeness', () => {
  it.each([0, 1, 2])('preserves metadata across %i unavailable event feeds', async failedCount => {
    const googleFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test' }))
      .mockResolvedValueOnce(Response.json({ items: calendars.map(c => ({ id: c.id, summary: c.name })) }));
    for (let i = 0; i < calendars.length; i++) {
      googleFetch.mockResolvedValueOnce(i < failedCount ? Response.json({ error: 'Unavailable' }, { status: 503 })
        : Response.json({ items: [{ id: 'event', summary: 'Synthetic event', start: { dateTime: events[i].start } }] }));
    }
    const worker = await fetchCalendarData(env, range, googleFetch);
    const data = await loadCalendarData({ fetchImpl: async () => Response.json(worker) });
    expect(data.calendars.map(c => c.id)).toEqual(['a', 'b']);
    expect(data.failedCalendarIds).toEqual(calendars.slice(0, failedCount).map(c => c.id));
    expect(data.partial).toBe(failedCount > 0);
    expect(data.events).toHaveLength(2 - failedCount);
  });
});

const controls = vi.hoisted(() => ({ createMonthAccordion: vi.fn(), createEventPopup: vi.fn(), installIdleFade: vi.fn() }));
vi.mock('../../public/src/rolling-calendar.js', () => ({ createMonthAccordion: controls.createMonthAccordion }));
vi.mock('../../public/src/event-popup.js', () => ({ createEventPopup: controls.createEventPopup }));
vi.mock('../../public/src/idle-fade.js', () => ({ installIdleFade: controls.installIdleFade }));

function element() {
  const classes = new Set();
  const listeners = new Map();
  return {
    dataset: {}, attributes: {}, style: {}, children: [], hidden: false, textContent: '',
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle(c, enabled) { if (enabled) classes.add(c); else classes.delete(c); } },
    set innerHTML(value) { if (value === '') this.children = []; },
    setAttribute(name, value) { this.attributes[name] = value; },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); },
    addEventListener(name, fn) { listeners.set(name, fn); },
    click() { return listeners.get('click')?.(); },
  };
}

async function setup(body) {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T12:15:00Z'));
  vi.clearAllMocks();
  controls.createMonthAccordion.mockImplementation(() => ({ destroy: vi.fn(), setVisibleCalendars: vi.fn(), goToToday: vi.fn() }));
  controls.createEventPopup.mockImplementation(() => ({ open: vi.fn(), destroy: vi.fn() }));
  const elems = Object.fromEntries(['#calendarStatus', '#calendarRetry', '#calendarContent', '#reloadButton',
    '#calendarNotice', '#monthAccordion', '#app', '#eventOverlay', '#eventClose', '#calendarFilters', '#sampleDataBadge']
    .map(id => [id, element()]));
  const message = element();
  elems['#calendarStatus'].querySelector = () => message;
  elems['#calendarContent'].hidden = true;
  elems['#calendarNotice'].hidden = true;
  let response = () => Response.json(body);
  vi.stubGlobal('document', { querySelector: id => elems[id], createElement: () => element() });
  vi.stubGlobal('window', { location: { search: '' }, setInterval });
  vi.stubGlobal('localStorage', { getItem() { throw new Error('Storage unavailable'); }, setItem() { throw new Error('Storage unavailable'); } });
  vi.stubGlobal('fetch', vi.fn(async () => response()));
  await import('../../public/src/app.js');
  await vi.advanceTimersByTimeAsync(0);
  return { elems, setResponse(data, status = 200) { response = () => Response.json(data, { status }); } };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('calendar entrypoint and filter behavior', () => {
  it('marks a failed chip without hiding healthy events, then recovers on silent refresh', async () => {
    const { elems, setResponse } = await setup({ calendars, events: [events[0]], partial: true, failedCalendarIds: ['b'] });
    const notice = elems['#calendarNotice'];
    const filters = elems['#calendarFilters'];
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe('1 calendar couldn’t refresh');
    expect(elems['#monthAccordion'].hidden).toBe(false);
    expect(controls.createMonthAccordion.mock.lastCall[0].events.map(e => e.id)).toEqual(['a:1']);
    expect(filters.children[1].classList.contains('is-unavailable-calendar')).toBe(true);
    expect(filters.children[1].attributes['aria-pressed']).toBe('true');
    filters.children[1].click();
    expect(filters.children[1].classList.contains('is-hidden-calendar')).toBe(true);
    setResponse({ calendars, events, partial: false, failedCalendarIds: [] });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(notice.hidden).toBe(true);
    expect(filters.children[1].classList.contains('is-unavailable-calendar')).toBe(false);
    expect(filters.children[1].attributes['aria-pressed']).toBe('false');
    expect([...controls.createMonthAccordion.mock.lastCall[0].visibleIds]).toEqual(['a']);
  });

  it('hides an all-failed schedule and restores a genuinely empty one on manual reload', async () => {
    const { elems, setResponse } = await setup({ calendars, events: [], partial: true, failedCalendarIds: ['a', 'b'] });
    expect(elems['#calendarContent'].hidden).toBe(false);
    expect(elems['#monthAccordion'].hidden).toBe(true);
    expect(elems['#calendarNotice'].textContent).toContain('Calendar schedules unavailable');
    expect(controls.createMonthAccordion).not.toHaveBeenCalled();
    expect(elems['#calendarFilters'].children.every(el => el.classList.contains('is-unavailable-calendar'))).toBe(true);
    setResponse({ calendars, events: [], partial: false, failedCalendarIds: [] });
    await elems['#reloadButton'].click();
    expect(elems['#monthAccordion'].hidden).toBe(false);
    expect(elems['#calendarNotice'].hidden).toBe(true);
    expect(controls.createMonthAccordion.mock.lastCall[0].events).toEqual([]);
  });

  it('closes an event popup from a calendar that loses access on refresh', async () => {
    const { elems, setResponse } = await setup({ calendars, events, partial: false, failedCalendarIds: [] });
    controls.createMonthAccordion.mock.lastCall[0].onEventClick(events[1]);
    elems['#eventOverlay'].hidden = false;
    setResponse({ calendars, events: [events[0]], partial: true, failedCalendarIds: ['b'] });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(elems['#eventOverlay'].hidden).toBe(true);
  });

  it('tears down popup controls after successful refreshes, including all-failed feeds', async () => {
    const { setResponse } = await setup({ calendars, events, partial: false, failedCalendarIds: [] });
    const first = controls.createEventPopup.mock.results[0].value;
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    const second = controls.createEventPopup.mock.results[1].value;
    setResponse({ calendars, events: [], partial: true, failedCalendarIds: ['a', 'b'] });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(second.destroy).toHaveBeenCalledTimes(1);
    expect(controls.createEventPopup).toHaveBeenCalledTimes(2);
  });

  it('flags a failed whole silent refresh without claiming the old schedule is current', async () => {
    const { elems, setResponse } = await setup({ calendars, events, partial: false, failedCalendarIds: [] });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setResponse({ error: { code: 'GOOGLE_CALENDAR_FAILED', message: 'Unavailable' } }, 502);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(elems['#monthAccordion'].hidden).toBe(false);
    expect(elems['#calendarNotice'].textContent).toContain('displayed events may be out of date');
    expect(controls.createMonthAccordion).toHaveBeenCalledTimes(1);
    setResponse({ calendars, events, partial: false, failedCalendarIds: [] });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(elems['#calendarNotice'].hidden).toBe(true);
    consoleError.mockRestore();
  });
});
