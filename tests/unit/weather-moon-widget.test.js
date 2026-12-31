import { afterEach, describe, expect, it, vi } from 'vitest';

function setup(instant) {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(instant));
  const elements = new Map();
  vi.stubGlobal('document', {
    getElementById: id => {
      if (!elements.has(id)) {
        elements.set(id, {
          textContent: '',
          innerHTML: '',
          classList: { add() {}, remove() {} },
          removeAttribute() {},
        });
      }
      return elements.get(id);
    },
  });
  vi.stubGlobal('window', { setInterval });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  return elements;
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('weather widget compact moon phase', () => {
  // Fixed dates around the approximation epoch, not an astronomy forecast.
  it.each([
    ['2000-01-06T18:14:00Z', '🌑', 'New', 0],
    ['2000-01-10T10:49:00Z', '🌒', 'Waxing', 15],
    ['2000-01-14T03:25:00Z', '🌓', 'Waxing', 50],
    ['2000-01-17T20:01:00Z', '🌔', 'Waxing', 85],
    ['2000-01-21T12:36:00Z', '🌕', 'Full', 100],
    ['2000-01-25T05:12:00Z', '🌖', 'Waning', 85],
    ['2000-01-28T21:47:00Z', '🌗', 'Waning', 50],
    ['2000-02-01T14:23:00Z', '🌘', 'Waning', 15],
  ])('renders %s as %s %s', async (instant, icon, trend, illumination) => {
    const ui = setup(instant);
    await import('../../public/widgets/weather.js');
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.get('moonValue').textContent).toBe(icon);
    expect(ui.get('moonSub').textContent).toBe(`${trend} · ${illumination}%`);
  });
});
