import { afterEach, describe, expect, it, vi } from 'vitest';

// Fixed excerpt from the verified January 2027 menu; do not depend on
// the scheduled importer retaining these dates in its rolling JSON.
const january = {
  menuMonth: '2027-01',
  updatedAt: '2026-12-25T15:42:33.529338Z',
  days: {
    '2026-12-31': 'Christmas\nBreak',
    '2027-01-01': 'No School\nHappy New\nYear!',
    '2027-01-04': 'No School',
    '2027-01-05': 'Chicken\nTaquitos\nFiesta Corn\nw/Black Beans\nFruit',
  },
};
const december = {
  menuMonth: '2026-12',
  updatedAt: '2026-12-20T12:00:00Z',
  days: { '2026-12-31': 'Christmas Break' },
};

function element() {
  const classes = new Set();
  return {
    textContent: '',
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
      toggle: (name, enabled = !classes.has(name)) => {
        if (enabled) classes.add(name);
        else classes.delete(name);
        return enabled;
      },
    },
  };
}

function setup(instant, data = january) {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(instant));
  const elements = Object.fromEntries(
    ['widget', 'status', 'todayDate', 'tomorrowDate', 'todayMeal', 'tomorrowMeal'].map(id => [id, element()]),
  );
  let response = { ok: true, json: async () => data };
  const documentEvents = new Map();
  const windowEvents = new Map();
  const document = {
    getElementById: id => elements[id],
    addEventListener: (event, callback) => documentEvents.set(event, callback),
    visibilityState: 'visible',
  };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', {
    location: { search: '' },
    setInterval,
    setTimeout,
    addEventListener: (event, callback) => windowEvents.set(event, callback),
  });
  vi.stubGlobal('fetch', vi.fn(async () => response));
  return {
    ...elements,
    setResponse: value => { response = { ok: true, json: async () => value }; },
    failResponse: () => { response = { ok: false, status: 503 }; },
    documentEvents, windowEvents, document,
  };
}

async function start() {
  await import('../../public/widgets/lunch-menu.js');
  await vi.advanceTimersByTimeAsync(0);
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lunch widget Pacific dates and data status', () => {
  it('displays the December 31 / January 1 fixture on a fresh render', async () => {
    const ui = setup('2027-01-01T07:59:59Z');
    await start();
    expect(ui.todayDate.textContent).toBe('Thu, Dec 31');
    expect(ui.todayMeal.textContent).toMatch(/Christmas\s+Break/);
    expect(ui.tomorrowDate.textContent).toBe('Fri, Jan 1');
    expect(ui.tomorrowMeal.textContent).toMatch(/No School/);
    expect(ui.widget.classList.contains('is-error')).toBe(false);
  });

  it('advances both rows at Pacific midnight without another network request', async () => {
    const ui = setup('2027-01-01T07:59:59Z');
    await start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ui.todayDate.textContent).toBe('Fri, Jan 1');
    expect(ui.todayMeal.textContent).toMatch(/No School/);
    expect(ui.tomorrowDate.textContent).toBe('Sat, Jan 2');
    expect(ui.tomorrowMeal.textContent).toBe('No lunch listed');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses the new date if a fetch completes after midnight', async () => {
    const ui = setup('2027-01-01T07:59:59Z');
    let resolve;
    fetch.mockImplementation(() => new Promise(done => { resolve = done; }));
    await start();
    expect(ui.todayMeal.textContent).toBe('Loading…');
    await vi.advanceTimersByTimeAsync(1000);
    resolve({ ok: true, json: async () => january });
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.todayDate.textContent).toBe('Fri, Jan 1');
    expect(ui.todayMeal.textContent).toMatch(/No School/);
    expect(ui.tomorrowMeal.textContent).toBe('No lunch listed');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('shows a normal weekend and the explicit January 4 closure / January 5 lunch', async () => {
    const ui = setup('2027-01-02T16:00:00Z');
    await start();
    expect(ui.todayMeal.textContent).toBe('No lunch listed');
    expect(ui.tomorrowMeal.textContent).toBe('No lunch listed');
    expect(ui.widget.classList.contains('is-error')).toBe(false);
    vi.setSystemTime(new Date('2027-01-04T16:00:00Z'));
    ui.windowEvents.get('pageshow')?.();
    expect(ui.todayMeal.textContent).toBe('No School');
    expect(ui.tomorrowMeal.textContent).toMatch(/Chicken\s+Taquitos/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('labels both missing rows when the cached menu is from a previous month', async () => {
    const ui = setup('2027-02-01T16:00:00Z');
    await start();
    expect(ui.todayMeal.textContent).toBe('February menu unavailable');
    expect(ui.tomorrowMeal.textContent).toBe('February menu unavailable');
    expect(ui.widget.classList.contains('is-error')).toBe(true);
    expect(ui.status.textContent).not.toMatch(/school.*not published|school.*still/i);
  });

  it('preserves an explicitly listed closure beyond the declared menu month', async () => {
    const ui = setup('2027-01-01T07:59:59Z', {
      ...december, days: { ...december.days, '2027-01-01': 'No School' },
    });
    await start();
    expect(ui.tomorrowMeal.textContent).toBe('No School');
    expect(ui.widget.classList.contains('is-error')).toBe(false);
  });

  it('clears old-month error state when the next scheduled fetch brings the new menu', async () => {
    const ui = setup('2027-01-01T01:59:59Z', december);
    await start();
    expect(ui.todayMeal.textContent).toBe('Christmas Break');
    expect(ui.tomorrowMeal.textContent).toBe('January menu unavailable');
    expect(ui.widget.classList.contains('is-error')).toBe(true);
    ui.setResponse(january);
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(ui.tomorrowMeal.textContent).toMatch(/No School/);
    expect(ui.widget.classList.contains('is-error')).toBe(false);
    expect(ui.status.textContent).toMatch(/Menu refreshed/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('clears fetch-error state and stale status on recovery without an updatedAt', async () => {
    const ui = setup('2027-01-04T16:00:00Z');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ui.failResponse();
    await start();
    expect(ui.todayMeal.textContent).toBe('Menu unavailable');
    expect(ui.widget.classList.contains('is-error')).toBe(true);
    ui.setResponse({ menuMonth: '2027-01', days: { '2027-01-04': 'No School', '2027-01-05': 'Chicken Taquitos' } });
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(ui.todayMeal.textContent).toBe('No School');
    expect(ui.tomorrowMeal.textContent).toBe('Chicken Taquitos');
    expect(ui.widget.classList.contains('is-error')).toBe(false);
    expect(ui.status.classList.contains('visible')).toBe(false);
    expect(ui.status.textContent).toBe('');
  });

  it('re-renders a visible tab after a skipped timer or clock change', async () => {
    const ui = setup('2027-01-01T07:59:59Z');
    await start();
    vi.setSystemTime(new Date('2027-01-01T08:02:00Z'));
    ui.documentEvents.get('visibilitychange')?.();
    expect(ui.todayDate.textContent).toBe('Fri, Jan 1');
    expect(ui.tomorrowDate.textContent).toBe('Sat, Jan 2');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses the Pacific midnight boundary after the DST transition', async () => {
    const ui = setup('2027-03-15T06:59:59Z', {
      menuMonth: '2027-03',
      days: { '2027-03-14': 'Sunday fixture', '2027-03-15': 'Monday fixture', '2027-03-16': 'Tuesday fixture' },
    });
    await start();
    expect(ui.todayMeal.textContent).toBe('Sunday fixture');
    await vi.advanceTimersByTimeAsync(1000);
    expect(ui.todayDate.textContent).toBe('Mon, Mar 15');
    expect(ui.todayMeal.textContent).toBe('Monday fixture');
    expect(ui.tomorrowMeal.textContent).toBe('Tuesday fixture');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
