import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMonthAccordion } from '../../public/src/rolling-calendar.js';
import { createWeekCalendar } from '../../public/src/week-calendar.js';
import { createEventPopup } from '../../public/src/event-popup.js';
import { config } from '../../public/src/config.js';

function element() {
  const listeners = new Map();
  const queries = new Map();
  return {
    children: [], hidden: true, scrollHeight: 1000, scrollTop: 0, clientHeight: 500,
    style: { setProperty() {} }, classList: { add() {} },
    set innerHTML(_) { this.children = []; },
    setAttribute() {},
    appendChild(child) { this.children.push(child); },
    querySelector(id) {
      if (!queries.has(id)) queries.set(id, element());
      return queries.get(id);
    },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    listenerCount(name) { return listeners.get(name)?.size || 0; },
    dispatch(name, target = this) {
      for (const fn of [...(listeners.get(name) || [])]) fn({ target });
    },
  };
}

let frames, instances, frameId;
function flushFrames() {
  for (const id of [...frames.keys()]) {
    const callback = frames.get(id);
    frames.delete(id);
    callback?.();
  }
}

beforeEach(() => {
  frames = new Map(); instances = []; frameId = 0;
  class Calendar {
    constructor(frame, options) {
      this.frame = frame;
      this.options = options;
      this.destroyed = false;
      this.updateSize = vi.fn(() => { if (this.destroyed) throw new Error('Resized destroyed grid'); });
      instances.push(this);
    }
    render() {}
    removeAllEvents() {}
    addEventSource() {}
    destroy() { this.destroyed = true; }
  }
  vi.stubGlobal('document', { createElement: element });
  vi.stubGlobal('window', { FullCalendar: { Calendar } });
  vi.stubGlobal('requestAnimationFrame', cb => { frames.set(++frameId, cb); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', id => frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

const options = { events: [], calendars: [], visibleIds: [], config, onEventClick() {} };

describe('rolling calendar lifecycle', () => {
  it('retains one scroll listener and mounts one grid after five replacements', () => {
    const container = element();
    let view;
    for (let i = 0; i < 6; i++) {
      view?.destroy();
      view = createMonthAccordion({ container, ...options });
      flushFrames();
      flushFrames();
    }
    expect(container.listenerCount('scroll')).toBe(1);
    const before = instances.length;
    container.scrollTop = 499;
    container.dispatch('scroll');
    flushFrames();
    flushFrames();
    expect(instances.length - before).toBe(1);
    expect(instances.filter(i => !i.destroyed)).toHaveLength(1);
    view.destroy();
    expect(container.listenerCount('scroll')).toBe(0);
  });

  it('does not mount a queued grid after teardown', () => {
    const container = element();
    const view = createMonthAccordion({ container, ...options });
    view.destroy();
    flushFrames();
    expect(instances).toHaveLength(0);
    expect(container.listenerCount('scroll')).toBe(0);
  });

  it('mounts only the latest render and still snaps to today on idle', () => {
    const container = element();
    const view = createMonthAccordion({ container, ...options });
    container.children[3].children[0].dispatch('click');
    container.scrollTop = 450;
    view.goToToday();
    flushFrames();
    flushFrames();
    expect(instances).toHaveLength(1);
    expect(container.children).toHaveLength(config.rolling.initialWeeks + 1);
    expect(container.children[1].className).toContain('is-expanded');
    expect(instances[0].updateSize).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('cancels resizing a destroyed FullCalendar grid', () => {
    const view = createWeekCalendar({ element: element(), ...options });
    view.destroy();
    expect(() => flushFrames()).not.toThrow();
    expect(instances[0].updateSize).not.toHaveBeenCalled();
  });
});

describe('event popup lifecycle', () => {
  it('removes abandoned close callbacks without hiding an unaffected open popup', () => {
    const overlay = element();
    const closeButton = element();
    let popup;
    for (let i = 0; i < 6; i++) {
      popup?.destroy();
      popup = createEventPopup({ overlay, closeButton, calendars: [] });
      popup.open({ title: 'Synthetic', allDay: true });
    }
    expect(closeButton.listenerCount('click')).toBe(1);
    expect(overlay.listenerCount('click')).toBe(1);
    expect(overlay.hidden).toBe(false);
    overlay.dispatch('click', element());
    expect(overlay.hidden).toBe(false);
    overlay.dispatch('click');
    expect(overlay.hidden).toBe(true);
    popup.open({ title: 'Synthetic', allDay: true });
    closeButton.dispatch('click');
    expect(overlay.hidden).toBe(true);
    popup.destroy();
    expect(closeButton.listenerCount('click')).toBe(0);
    expect(overlay.listenerCount('click')).toBe(0);
  });
});
