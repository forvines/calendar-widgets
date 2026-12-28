import { describe, expect, it } from 'vitest';
import { tafStatus } from '../../public/widgets/aviation-core.js';
import { normalizeTaf } from '../../worker/aviation-awc.js';

const now = Date.parse('2026-12-25T18:32:00Z');
const expired = normalizeTaf({
  icaoId: 'KTCM', validTimeFrom: 1798120800, validTimeTo: 1798196400,
  fcsts: [{ timeFrom: 1798120800, visib: '5', clouds: [{ cover: 'BKN', base: 2000 }] }],
});
const expiry = Date.parse(expired.period.to);

describe('TAF validity is based on the bulletin, not cache retrieval', () => {
  it('recognizes the holiday McChord bulletin as stale even after a fresh fetch', () => {
    expect(tafStatus(expired, now)).toBe('STALE');
    expect(tafStatus({ ...expired, cachedAt: now }, now)).toBe('STALE');
  });
  it('is valid immediately before but not at expiration', () => {
    expect(tafStatus(expired, expiry - 1)).toBe('CURRENT');
    expect(tafStatus(expired, expiry)).toBe('STALE');
  });
  it('does not represent future validity as current', () => {
    expect(tafStatus(expired, Date.parse(expired.period.from) - 1)).toBe('NOT_YET_VALID');
    expect(tafStatus(expired, Date.parse(expired.period.from))).toBe('CURRENT');
  });
  it.each([undefined, { ...expired, period: {} }, { ...expired, forecast: [] },
    { ...expired, period: { from: expired.period.to, to: expired.period.from } },
    { ...expired, period: { from: 'invalid', to: expired.period.to } },
  ])('does not guess missing or invalid forecast windows %#', report => {
    expect(tafStatus(report, now)).toBe('NO_FORECAST');
  });
});
