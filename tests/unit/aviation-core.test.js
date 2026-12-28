import { describe, expect, it } from 'vitest';
import {
  categoryFromForecast,
  ceilingFromClouds,
  conditionsText,
  formatVisibility,
  metarCategory,
  periodLabel,
  windText,
} from '../../public/widgets/aviation-core.js';

describe('aviation flight categories', () => {
  it.each([
    [{ visibility: { miles: 10 }, clouds: [] }, 'VFR'],
    [{ visibility: { miles: 5 }, clouds: [] }, 'MVFR'],
    [{ visibility: { miles: 3 }, clouds: [] }, 'MVFR'],
    [{ visibility: { miles: 2.99 }, clouds: [] }, 'IFR'],
    [{ visibility: { miles: 0.99 }, clouds: [] }, 'LIFR'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'BKN', feet: 3000 }] }, 'MVFR'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'OVC', feet: 999 }] }, 'IFR'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'VV', feet: 499 }] }, 'LIFR'],
  ])('classifies %# as %s', (forecast, category) => {
    expect(categoryFromForecast(forecast)).toBe(category);
  });

  it('uses the worst of visibility and ceiling', () => {
    expect(categoryFromForecast({
      visibility: { miles: 0.5 },
      clouds: [{ code: 'BKN', feet: 5000 }],
    })).toBe('LIFR');
  });
});

describe('aviation report formatting', () => {
  it('selects the lowest broken, overcast, or vertical-visibility layer', () => {
    expect(ceilingFromClouds([
      { code: 'SCT', feet: 800 },
      { code: 'OVC', feet: 2200 },
      { code: 'BKN', feet: 1400 },
    ])).toEqual({ code: 'BKN', feet: 1400 });
  });

  it('formats fixed and variable winds with optional gusts', () => {
    expect(windText({ degrees: 90, speed: { kts: 8 }, gust: { kts: 16 } }))
      .toBe('090° 8G16 kt');
    expect(windText({ direction: 'VRB', speed: { kts: 4 } })).toBe('VRB 4 kt');
    expect(windText(null)).toBe('—');
  });

  it('formats visibility text, numeric visibility, and missing values', () => {
    expect(formatVisibility({ text: 'Greater than 6 miles' })).toBe('>6 SM');
    expect(formatVisibility({ miles: 2.5 })).toBe('2.5 SM');
    expect(formatVisibility()).toBe('—');
  });

  it('combines decoded conditions and handles empty reports', () => {
    expect(conditionsText([{ text: 'Light rain' }, { code: 'BR' }]))
      .toBe('Light rain, BR');
    expect(conditionsText([])).toBe('None');
  });

  it('formats initial, from, and temporary TAF periods in Zulu time', () => {
    expect(periodLabel({ change: { code: 'INITIAL' } })).toBe('INITIAL');
    expect(periodLabel({ change: {
      code: 'FM',
      period: { from: '2026-08-31T18:00:00Z' },
    } })).toBe('FM 31/18Z');
    expect(periodLabel({ change: {
      code: 'TEMPO',
      period: {
        from: '2026-08-31T20:00:00Z',
        to: '2026-09-01T00:00:00Z',
      },
    } })).toBe('TEMPO 31/20Z–01/00Z');
  });
});


// METAR observations require fresh, complete data before assigning a category.
const now = Date.parse('2026-12-25T09:00:00Z');
const observed = '2026-12-25T08:56:00Z';

describe('METAR completeness and freshness', () => {
  it.each([
    [{}, 'UNK'],
    [{ visibility: { miles: 10 }, clouds: [] }, 'UNK'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'OVC' }] }, 'UNK'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'OVC', feet: -1 }] }, 'UNK'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'XXX' }] }, 'UNK'],
    [{ visibility: { miles: -1 }, clouds: [{ code: 'CLR' }] }, 'UNK'],
    [{ clouds: [{ code: 'BKN', feet: 800 }] }, 'UNK'],
    [{ clouds: [{ code: 'VV', feet: 200 }] }, 'LIFR'],
    [{ visibility: { miles: 0.5 }, clouds: [] }, 'LIFR'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'CLR' }] }, 'VFR'],
    [{ visibility: { miles: 3 }, clouds: [{ code: 'SCT', feet: 4000 }] }, 'MVFR'],
    [{ visibility: { miles: 10 }, clouds: [{ code: 'BKN', feet: 800 }] }, 'IFR'],
    [{ flight_category: 'MVFR' }, 'MVFR'],
    [{ flight_category: 'UNKNOWN', visibility: { miles: 10 } }, 'UNK'],
  ])('classifies fresh METAR %# as %s', (report, category) => {
    expect(metarCategory({ ...report, observed }, now)).toBe(category);
  });

  it('does not color missing, malformed, future or stale observations green', () => {
    expect(metarCategory(null, now)).toBe('UNK');
    expect(metarCategory({ flight_category: 'VFR' }, now)).toBe('UNK');
    expect(metarCategory({ flight_category: 'VFR', observed: 'invalid' }, now)).toBe('UNK');
    expect(metarCategory({ flight_category: 'VFR', observed: '2026-12-25T09:10:00Z' }, now)).toBe('UNK');
    expect(metarCategory({ flight_category: 'VFR', observed: '2026-12-25T07:00:00Z' }, now)).toBe('VFR');
    expect(metarCategory({ flight_category: 'VFR', observed: '2026-12-25T06:59:59Z' }, now)).toBe('STALE');
  });
});
