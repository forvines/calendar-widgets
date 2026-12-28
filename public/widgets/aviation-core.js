export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function periodLabel(section) {
  const change = section?.change || {};
  const code = change.code || 'INITIAL';
  const period = change.period || {};
  const from = period.from ? new Date(period.from) : null;
  const to = period.to ? new Date(period.to) : null;

  const dayHour = date => date && !Number.isNaN(date.getTime())
    ? `${pad2(date.getUTCDate())}/${pad2(date.getUTCHours())}Z`
    : '';

  if (code === 'INITIAL') return period.from ? `INIT ${dayHour(from)}` : 'INITIAL';
  if (code === 'FM') return `FM ${dayHour(from)}`;
  if (from && to) return `${code} ${dayHour(from)}–${dayHour(to)}`;
  return code;
}

export function windText(wind) {
  if (!wind) return '—';

  const direction = wind.direction === 'VRB' || wind.degrees == null
    ? wind.direction || 'VRB'
    : `${String(Math.round(wind.degrees)).padStart(3, '0')}°`;
  const speed = wind.speed?.kts;
  const gust = wind.gust?.kts;

  if (speed == null) return direction;
  return `${direction} ${speed}${gust != null ? `G${gust}` : ''} kt`;
}

export function ceilingFromClouds(clouds) {
  if (!Array.isArray(clouds)) return null;
  return clouds
    .filter(cloud => ['BKN', 'OVC', 'VV'].includes(cloud?.code) && Number.isFinite(cloud?.feet))
    .sort((a, b) => a.feet - b.feet)[0] || null;
}

export function categoryFromForecast(section) {
  const visibility = section?.visibility?.miles;
  const ceiling = ceilingFromClouds(section?.clouds)?.feet;
  let rank = 0;

  if (Number.isFinite(visibility)) {
    if (visibility < 1) rank = Math.max(rank, 3);
    else if (visibility < 3) rank = Math.max(rank, 2);
    else if (visibility <= 5) rank = Math.max(rank, 1);
  }

  if (Number.isFinite(ceiling)) {
    if (ceiling < 500) rank = Math.max(rank, 3);
    else if (ceiling < 1000) rank = Math.max(rank, 2);
    else if (ceiling <= 3000) rank = Math.max(rank, 1);
  }

  return ['VFR', 'MVFR', 'IFR', 'LIFR'][rank];
}

export function conditionsText(conditions) {
  if (!Array.isArray(conditions) || conditions.length === 0) return 'None';
  return conditions.map(condition => condition.text || condition.code).filter(Boolean).join(', ');
}

export function formatVisibility(visibility) {
  if (!visibility) return '—';
  if (visibility.text) {
    return visibility.text
      .replace('Greater than ', '>')
      .replace(' miles', ' SM')
      .replace(' mile', ' SM');
  }
  return Number.isFinite(visibility.miles) ? `${visibility.miles} SM` : '—';
}

// A cached METAR is not current merely because the Worker served it recently.
// Match the two-hour stale threshold used by the Pi regional display.
const METAR_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const METAR_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const FLIGHT_CATEGORIES = ['VFR', 'MVFR', 'IFR', 'LIFR'];
const CEILING_CODES = ['BKN', 'OVC', 'VV'];
const CLEAR_CODES = ['SKC', 'CLR', 'NSC', 'NCD'];
const NON_CEILING_CODES = ['FEW', 'SCT'];

function nonnegativeNumber(value) {
  return Number.isFinite(value) && value >= 0;
}

// METARs, unlike TAF change groups, must supply enough measured information
// to establish an exact category. Missing sky is not the same as clear sky.
export function metarCategory(report, now = Date.now()) {
  if (!report) return 'UNK';
  const observed = typeof report.observed === 'string' ? Date.parse(report.observed) : NaN;
  if (!Number.isFinite(observed) || observed > now + METAR_FUTURE_TOLERANCE_MS) return 'UNK';
  if (now - observed > METAR_MAX_AGE_MS) return 'STALE';

  if (FLIGHT_CATEGORIES.includes(report.flight_category)) return report.flight_category;

  const visibility = report.visibility?.miles;
  const visibilityKnown = nonnegativeNumber(visibility);
  const clouds = Array.isArray(report.clouds) ? report.clouds : [];
  const validClouds = clouds.filter(cloud =>
    CEILING_CODES.includes(cloud?.code) && nonnegativeNumber(cloud.feet));
  const ceiling = ceilingFromClouds(validClouds)?.feet;
  // Either measured LIFR threshold alone establishes the worst category.
  if ((visibilityKnown && visibility < 1) || (Number.isFinite(ceiling) && ceiling < 500)) return 'LIFR';

  const skyKnown = clouds.length > 0 && clouds.every(cloud =>
    CLEAR_CODES.includes(cloud?.code)
    || ([...CEILING_CODES, ...NON_CEILING_CODES].includes(cloud?.code) && nonnegativeNumber(cloud.feet)));
  if (!visibilityKnown || !skyKnown) return 'UNK';

  return categoryFromForecast({ visibility: { miles: visibility }, clouds: validClouds });
}


// A forecast is current only inside the actual bulletin validity window.
// Cache age and the time of a successful fetch cannot establish validity.
export function tafStatus(report, now = Date.now()) {
  const from = typeof report?.period?.from === 'string' ? Date.parse(report.period.from) : NaN;
  const to = typeof report?.period?.to === 'string' ? Date.parse(report.period.to) : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from
    || !Array.isArray(report?.forecast) || !report.forecast.length) return 'NO_FORECAST';
  if (now >= to) return 'STALE';
  if (now < from) return 'NOT_YET_VALID';
  return 'CURRENT';
}
