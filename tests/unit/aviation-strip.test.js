import { afterEach, describe, expect, it, vi } from 'vitest';

function element() {
  return {
    classList: { add: vi.fn(), remove: vi.fn() },
    children: [],
    _html: '',
    set innerHTML(value) { this._html = value; this.children = []; },
    get innerHTML() { return this._html; },
    appendChild(child) { this.children.push(child); },
    addEventListener: vi.fn(),
  };
}

function setup(body) {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T09:00:00Z'));
  const strip = element();
  const rows = element();
  const error = element();
  vi.stubGlobal('document', {
    getElementById: id => ({ strip, rows, errorText: error })[id],
    createElement: () => element(),
  });
  vi.stubGlobal('window', { location: { search: '' }, setInterval });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => body })));
  return rows;
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('aviation strip METAR rendering', () => {
  it('shows unknown for remarks-only data and preserves TAF classification', async () => {
    const rows = setup({
      metar: [{ icao: 'KPLU', observed: '2026-12-25T08:56:00Z', raw_text: 'AUTO RMK AO2 SLPNO' }],
      taf: [{ icao: 'KTCM', forecast: [{ visibility: { miles: 10 }, clouds: [] }] }],
    });
    await import('../../public/widgets/aviation-strip.js');
    await vi.advanceTimersByTimeAsync(0);
    expect(rows.children[0].innerHTML).toContain('stnpill UNK');
    expect(rows.children[1].innerHTML).toContain('tafpill VFR');
  });

  it('marks a previously fresh report stale even without another fetch', async () => {
    const rows = setup({
      metar: [{ icao: 'KPLU', observed: '2026-12-25T07:01:00Z', flight_category: 'VFR' }],
      taf: [],
    });
    await import('../../public/widgets/aviation-strip.js');
    await vi.advanceTimersByTimeAsync(0);
    expect(rows.children[0].innerHTML).toContain('stnpill VFR');
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    expect(fetch).toHaveBeenCalledTimes(2); // no new METAR or TAF fetch yet
    expect(rows.children[0].innerHTML).toContain('stnpill STALE');
  });
});
