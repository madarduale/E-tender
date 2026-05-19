import { getCountryName } from './data/countries';

export function formatDate(dateString, options = {}) {
  if (!dateString) {
    return 'Not scheduled';
  }
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: options.withTime === false ? undefined : 'short',
  }).format(new Date(dateString));
}

export function formatRelativeTime(dateString) {
  if (!dateString) {
    return 'now';
  }
  const diffMs = new Date(dateString).getTime() - Date.now();
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));
  if (Math.abs(diffHours) < 24) {
    return `${Math.abs(diffHours)} hour${Math.abs(diffHours) === 1 ? '' : 's'} ${diffHours >= 0 ? 'left' : 'ago'}`;
  }
  const diffDays = Math.round(diffHours / 24);
  return `${Math.abs(diffDays)} day${Math.abs(diffDays) === 1 ? '' : 's'} ${diffDays >= 0 ? 'left' : 'ago'}`;
}

export function matchesDateTimeRange(dateString, fromValue, toValue) {
  if (!dateString) {
    return false;
  }
  const value = new Date(dateString).getTime();
  if (Number.isNaN(value)) {
    return false;
  }
  const fromTime = fromValue ? new Date(fromValue).getTime() : null;
  const toTime = toValue ? new Date(toValue).getTime() : null;
  if (fromTime && value < fromTime) {
    return false;
  }
  if (toTime && value > toTime) {
    return false;
  }
  return true;
}

export function buildPublicUrl(slug) {
  return `${window.location.origin}/transparency/${slug}`;
}

export function formatTenderScopeLabel(tender) {
  if (!tender) {
    return '';
  }
  const applicationLevels = tender.application_levels || [];
  const countryName = getCountryName(tender.country_code || '');
  const states = tender.scope_states || [];
  const cities = tender.scope_cities || [];
  const parts = [];
  if (applicationLevels.includes('international') || tender.scope_type === 'international' || tender.is_international) {
    parts.push('International');
  }
  if (applicationLevels.includes('country') || (!applicationLevels.length && !tender.is_international)) {
    parts.push(countryName ? `Country: ${countryName}` : 'Country');
  }
  if (applicationLevels.includes('state')) {
    parts.push(states.length ? `States: ${states.join(', ')}` : 'State');
  }
  if (applicationLevels.includes('city')) {
    parts.push(cities.length ? `Cities: ${cities.join(', ')}` : 'City');
  }
  return parts.length ? `Apply from: ${parts.join(' | ')}` : 'Apply from: Not set';
}

export function formatTenderLocationLabel(tender) {
  if (!tender) {
    return '';
  }
  const locationLevels = tender.location_levels || [];
  const countryName = getCountryName(tender.location_country_code || tender.country_code || '');
  const states = tender.location_states || [];
  const cities = tender.location_cities || [];
  const parts = [];
  if (locationLevels.includes('country') || !locationLevels.length) {
    parts.push(countryName ? `Country: ${countryName}` : 'Country');
  }
  if (locationLevels.includes('state')) {
    parts.push(states.length ? `States: ${states.join(', ')}` : 'State');
  }
  if (locationLevels.includes('city')) {
    parts.push(cities.length ? `Cities: ${cities.join(', ')}` : 'City');
  }
  return parts.length ? `Happening in: ${parts.join(' | ')}` : 'Happening in: Not set';
}

export function summarizeFileSize(file) {
  if (!file) {
    return '';
  }
  return `${(file.size / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRoleLabel(role) {
  if (!role) {
    return '';
  }
  if (role === 'source_leader') {
    return 'Source Leader';
  }
  if (role === 'procurement_officer') {
    return 'Procurement Officer';
  }
  return role
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const DEFAULT_TIMEZONE_BY_COUNTRY = {
  SO: 'Africa/Mogadishu',
  DJ: 'Africa/Djibouti',
  ET: 'Africa/Addis_Ababa',
  KE: 'Africa/Nairobi',
  UG: 'Africa/Kampala',
  RW: 'Africa/Kigali',
  TZ: 'Africa/Dar_es_Salaam',
  EG: 'Africa/Cairo',
  ZA: 'Africa/Johannesburg',
  AE: 'Asia/Dubai',
  QA: 'Asia/Qatar',
  SA: 'Asia/Riyadh',
  IN: 'Asia/Kolkata',
  CN: 'Asia/Shanghai',
  JP: 'Asia/Tokyo',
  GB: 'Europe/London',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  TR: 'Europe/Istanbul',
  US: 'America/New_York',
  CA: 'America/Toronto',
  AU: 'Australia/Sydney',
};

export function getDefaultTimezoneForCountry(countryCode) {
  return DEFAULT_TIMEZONE_BY_COUNTRY[countryCode] || 'UTC';
}

export const TIMEZONE_CITY_OPTIONS = [
  { value: 'Africa/Mogadishu', label: 'GMT+03:00 - Mogadishu', offset: '+03:00' },
  { value: 'Africa/Nairobi', label: 'GMT+03:00 - Nairobi', offset: '+03:00' },
  { value: 'Africa/Addis_Ababa', label: 'GMT+03:00 - Addis Ababa', offset: '+03:00' },
  { value: 'Africa/Cairo', label: 'GMT+02:00 - Cairo', offset: '+02:00' },
  { value: 'Europe/London', label: 'GMT+00:00 - London', offset: '+00:00' },
  { value: 'Asia/Dubai', label: 'GMT+04:00 - Dubai', offset: '+04:00' },
  { value: 'America/New_York', label: 'GMT-05:00 - New York', offset: '-05:00' },
];

export function getTimezoneOption(value) {
  return TIMEZONE_CITY_OPTIONS.find((option) => option.value === value) || TIMEZONE_CITY_OPTIONS[0];
}
