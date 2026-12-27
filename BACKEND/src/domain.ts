import { scheduleUserRefresh } from './liveEvents.js';
import crypto from 'node:crypto';
import { db, id, now } from './database.js';
import { enqueuePush } from './push.js';

export type Gender = 'Man' | 'Woman' | 'Other';

export interface UserRow {
  id: string; token_hash: string | null; bloom_id: string; name: string; avatar: string;
  country: string; city: string; flag: string; age: number; gender: Gender; language: string;
  level: number; verified: number; about: string; interests: string; points: number;
  premium_until: string | null; is_demo: number; theme: 'light' | 'dark'; font_scale: number;
  latitude: number | null; longitude: number | null; area: string; country_code: string;
  origin_country: string; origin_country_code: string; origin_flag: string;
  location_consent: number; location_updated_at: string | null; is_creator: number;
  age_confirmed: number; picture_selected: number; name_confirmed: number; app_mode: 'user' | 'creator';
  created_at: string; updated_at: string;
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  india: 'IN', 'united states': 'US', usa: 'US', 'united kingdom': 'GB', uk: 'GB',
  canada: 'CA', australia: 'AU', spain: 'ES', brazil: 'BR', germany: 'DE', france: 'FR',
  italy: 'IT', japan: 'JP', 'south korea': 'KR', korea: 'KR', china: 'CN', singapore: 'SG',
  'united arab emirates': 'AE', uae: 'AE', dubai: 'AE', mexico: 'MX', netherlands: 'NL',
  sweden: 'SE', norway: 'NO', switzerland: 'CH', portugal: 'PT', poland: 'PL', turkey: 'TR',
  russia: 'RU', indonesia: 'ID', philippines: 'PH', thailand: 'TH', vietnam: 'VN', malaysia: 'MY',
  pakistan: 'PK', bangladesh: 'BD', nepal: 'NP', 'sri lanka': 'LK', 'new zealand': 'NZ',
  'south africa': 'ZA', nigeria: 'NG', egypt: 'EG', argentina: 'AR', colombia: 'CO',
  chile: 'CL', ireland: 'IE', belgium: 'BE', austria: 'AT', greece: 'GR', 'saudi arabia': 'SA',
  qatar: 'QA', israel: 'IL', ukraine: 'UA', kenya: 'KE', morocco: 'MA',
};

export function codeToFlag(code?: string | null): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code.trim())) return '🌍';
  const upper = code.trim().toUpperCase();
  return String.fromCodePoint(127397 + upper.charCodeAt(0), 127397 + upper.charCodeAt(1));
}

export function resolveCountryMeta(country?: string | null, countryCode?: string | null) {
  const cleanCountry = (country ?? '').trim();
  const cleanCode = (countryCode ?? '').trim().toUpperCase();
  const inferredCode = /^[A-Z]{2}$/.test(cleanCode)
    ? cleanCode
    : COUNTRY_NAME_TO_CODE[cleanCountry.toLowerCase()] ?? '';
  const flag = inferredCode ? codeToFlag(inferredCode) : '🌍';
  return {
    country: cleanCountry || 'Private',
    countryCode: inferredCode,
    flag,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Deterministic 2-3 km radius obfuscation for free viewers (refreshes daily so coordinates never reveal exact home)
export function approximateCoordinates(userId: string, lat: number, lng: number) {
  const day = new Date().toISOString().slice(0, 10);
  const digest = crypto.createHash('sha256').update(`${userId}:${day}:approx`).digest();
  const angle = (digest.readUInt16BE(0) / 65535) * Math.PI * 2;
  const radiusKm = 2.0 + (digest.readUInt16BE(2) / 65535) * 1.0; // 2.0 to 3.0 km
  const dLat = (radiusKm * Math.cos(angle)) / 111.32;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLng = (radiusKm * Math.sin(angle)) / (111.32 * cosLat);
  return {
    latitude: Number((lat + dLat).toFixed(4)),
    longitude: Number((lng + dLng).toFixed(4)),
    radiusKm: Number(radiusKm.toFixed(1)),
  };
}

export function isPremium(user: UserRow) {
  return Boolean(user.premium_until && new Date(user.premium_until).getTime() > Date.now());
}

export function isApprovedCreator(user: UserRow): boolean {
  if (user.is_creator) return true;
  const row = db.prepare("SELECT 1 FROM creator_applications WHERE user_id=? AND status='approved' LIMIT 1").get(user.id);
  return Boolean(row);
}

export function formatLocationForViewer(target: UserRow, viewer?: UserRow | null) {
  const originCountry = target.origin_country || target.country || 'Private';
  const originMeta = resolveCountryMeta(originCountry, target.origin_country_code || target.country_code);
  const originFlag = target.origin_flag || (originMeta.flag !== '🌍' ? originMeta.flag : target.flag || '🌍');
  const hasCoords = typeof target.latitude === 'number' && typeof target.longitude === 'number';
  const viewerHasCoords = Boolean(viewer && typeof viewer.latitude === 'number' && typeof viewer.longitude === 'number');
  const exactDistance = hasCoords && viewerHasCoords
    ? haversineKm(viewer!.latitude!, viewer!.longitude!, target.latitude!, target.longitude!)
    : null;
  const canSeeExact = Boolean(viewer && (viewer.id === target.id || (isPremium(viewer) && Boolean(target.location_consent))));

  if (!hasCoords) {
    const label = target.city && target.city !== 'Private'
      ? (canSeeExact && target.area ? `${target.area}, ${target.city}, ${target.country}` : `${target.city}, ${target.country}`)
      : target.country;
    return {
      locationPrecision: (canSeeExact ? 'exact' : 'approximate') as 'exact' | 'approximate',
      locationLabel: label,
      exactArea: canSeeExact ? (target.area || null) : null,
      distanceKm: null as number | null,
      distanceLabel: target.city && target.city !== 'Private' ? (canSeeExact ? `${target.area ? `${target.area}, ` : ''}${target.city}` : `${target.city}`) : 'Location private',
      approxRadiusKm: canSeeExact ? 0 : 3,
      latitude: null as number | null,
      longitude: null as number | null,
      originCountry: originMeta.country,
      originCountryCode: originMeta.countryCode,
      originFlag,
    };
  }

  if (canSeeExact) {
    const rounded = exactDistance !== null ? Number(exactDistance.toFixed(1)) : null;
    const distanceLabel = rounded === null
      ? `${target.area ? `${target.area}, ` : ''}${target.city}`
      : rounded < 1
        ? `${Math.max(50, Math.round(rounded * 1000))} m away`
        : `${rounded} km away`;
    const locationLabel = target.area
      ? `${target.area}, ${target.city}, ${target.country}`
      : `${target.city}, ${target.country}`;
    return {
      locationPrecision: 'exact' as const,
      locationLabel,
      exactArea: target.area || null,
      distanceKm: rounded,
      distanceLabel,
      approxRadiusKm: 0,
      latitude: target.latitude,
      longitude: target.longitude,
      originCountry: originMeta.country,
      originCountryCode: originMeta.countryCode,
      originFlag,
    };
  }

  const approx = approximateCoordinates(target.id, target.latitude!, target.longitude!);
  const approxDistance = viewerHasCoords
    ? haversineKm(viewer!.latitude!, viewer!.longitude!, approx.latitude, approx.longitude)
    : null;
  const distanceKm = approxDistance !== null ? Number(Math.max(2.5, Math.round(approxDistance * 2) / 2).toFixed(1)) : null;
  const distanceLabel = distanceKm === null
    ? `${target.city}`
    : `${Math.round(distanceKm)} km away`;

  return {
    locationPrecision: 'approximate' as const,
    locationLabel: `${target.city}, ${target.country}`,
    exactArea: null as string | null,
    distanceKm,
    distanceLabel,
    approxRadiusKm: approx.radiusKm,
    latitude: approx.latitude,
    longitude: approx.longitude,
    originCountry: originMeta.country,
    originCountryCode: originMeta.countryCode,
    originFlag,
  };
}

export function publicUser(user: UserRow, viewer?: UserRow | null) {
  const loc = formatLocationForViewer(user, viewer);
  const countryMeta = resolveCountryMeta(user.country, user.country_code);
  const flag = user.flag && user.flag !== '🌍' ? user.flag : countryMeta.flag;
  return {
    id: user.id,
    bloomId: user.bloom_id,
    name: user.name,
    avatar: user.avatar,
    country: user.country,
    countryCode: user.country_code || countryMeta.countryCode,
    city: user.city,
    flag,
    age: user.age,
    gender: user.gender,
    language: user.language,
    level: user.level,
    verified: Boolean(user.verified),
    isCreator: isApprovedCreator(user),
    about: user.about,
    interests: JSON.parse(user.interests) as string[],
    isDemo: Boolean(user.is_demo),
    locationConsent: Boolean(user.location_consent),
    locationPrecision: loc.locationPrecision,
    locationLabel: loc.locationLabel,
    exactArea: loc.exactArea,
    distanceKm: loc.distanceKm,
    distanceLabel: loc.distanceLabel,
    approxRadiusKm: loc.approxRadiusKm,
    latitude: loc.latitude,
    longitude: loc.longitude,
    originCountry: loc.originCountry,
    originCountryCode: loc.originCountryCode,
    originFlag: loc.originFlag,
  };
}

export function privateUser(user: UserRow) {
  const walletRow = db.prepare('SELECT purchased_coins, earned_coins FROM coin_wallets WHERE user_id=?').get(user.id) as { purchased_coins: number; earned_coins: number } | undefined;
  const totalCoins = (walletRow?.purchased_coins ?? 0) + (walletRow?.earned_coins ?? 0);
  return {
    ...publicUser(user, user),
    ageConfirmed: Boolean(user.age_confirmed),
    pictureSelected: Boolean(user.picture_selected),
    nameConfirmed: Boolean(user.name_confirmed),
    appMode: user.app_mode,
    points: user.points,
    coins: totalCoins,
    premium: isPremium(user),
    premiumUntil: user.premium_until,
    theme: user.theme,
    fontScale: user.font_scale,
    area: user.area,
  };
}

export function createNotification(userId: string, kind: string, title: string, body: string, actorId?: string | null, referenceId?: string | null, data: Record<string, unknown> = {}, ttlSeconds = 86400) {
  const notifId = id('ntf');
  const createdAt = now();
  db.transaction(() => {
    db.prepare('INSERT INTO notifications (id, user_id, kind, title, body, actor_id, reference_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(notifId, userId, kind, title, body, actorId ?? null, referenceId ?? null, createdAt);
    enqueuePush(notifId, userId, { ...data, kind, actorId: actorId ?? null, referenceId: referenceId ?? null }, ttlSeconds);
  })();
  if (kind !== 'chat_message') scheduleUserRefresh(userId);
  return { id: notifId, userId, kind, title, body, actorId: actorId ?? null, referenceId: referenceId ?? null, readAt: null, createdAt };
}
