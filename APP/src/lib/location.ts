import { Platform } from 'react-native';

export interface CountryOption {
  name: string;
  code: string;
  flag: string;
  defaultCity: string;
  lat: number;
  lng: number;
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { name: 'India', code: 'IN', flag: '🇮🇳', defaultCity: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'United States', code: 'US', flag: '🇺🇸', defaultCity: 'New York', lat: 40.7128, lng: -74.006 },
  { name: 'United Kingdom', code: 'GB', flag: '🇬🇧', defaultCity: 'London', lat: 51.5074, lng: -0.1278 },
  { name: 'Canada', code: 'CA', flag: '🇨🇦', defaultCity: 'Toronto', lat: 43.6532, lng: -79.3832 },
  { name: 'Australia', code: 'AU', flag: '🇦🇺', defaultCity: 'Sydney', lat: -33.8688, lng: 151.2093 },
  { name: 'United Arab Emirates', code: 'AE', flag: '🇦🇪', defaultCity: 'Dubai', lat: 25.2048, lng: 55.2708 },
  { name: 'Spain', code: 'ES', flag: '🇪🇸', defaultCity: 'Barcelona', lat: 41.3874, lng: 2.1686 },
  { name: 'Brazil', code: 'BR', flag: '🇧🇷', defaultCity: 'Rio de Janeiro', lat: -22.9068, lng: -43.1729 },
  { name: 'Germany', code: 'DE', flag: '🇩🇪', defaultCity: 'Berlin', lat: 52.52, lng: 13.405 },
  { name: 'France', code: 'FR', flag: '🇫🇷', defaultCity: 'Paris', lat: 48.8566, lng: 2.3522 },
  { name: 'Japan', code: 'JP', flag: '🇯🇵', defaultCity: 'Tokyo', lat: 35.6762, lng: 139.6503 },
  { name: 'Singapore', code: 'SG', flag: '🇸🇬', defaultCity: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { name: 'Italy', code: 'IT', flag: '🇮🇹', defaultCity: 'Milan', lat: 45.4642, lng: 9.19 },
  { name: 'South Korea', code: 'KR', flag: '🇰🇷', defaultCity: 'Seoul', lat: 37.5665, lng: 126.978 },
  { name: 'Netherlands', code: 'NL', flag: '🇳🇱', defaultCity: 'Amsterdam', lat: 52.3676, lng: 4.9041 },
  { name: 'Mexico', code: 'MX', flag: '🇲🇽', defaultCity: 'Mexico City', lat: 19.4326, lng: -99.1332 },
  { name: 'Nepal', code: 'NP', flag: '🇳🇵', defaultCity: 'Kathmandu', lat: 27.7172, lng: 85.324 },
  { name: 'Bangladesh', code: 'BD', flag: '🇧🇩', defaultCity: 'Dhaka', lat: 23.8103, lng: 90.4125 },
  { name: 'Sri Lanka', code: 'LK', flag: '🇱🇰', defaultCity: 'Colombo', lat: 6.9271, lng: 79.8612 },
  { name: 'Pakistan', code: 'PK', flag: '🇵🇰', defaultCity: 'Lahore', lat: 31.5204, lng: 74.3587 },
];

export function countryCodeToFlag(code?: string | null): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code.trim())) return '🌍';
  const upper = code.trim().toUpperCase();
  return String.fromCodePoint(127397 + upper.charCodeAt(0), 127397 + upper.charCodeAt(1));
}

export function flagForCountry(country?: string | null, code?: string | null): string {
  if (code && /^[A-Za-z]{2}$/.test(code.trim())) return countryCodeToFlag(code);
  const found = COUNTRY_OPTIONS.find((item) => item.name.toLowerCase() === (country ?? '').trim().toLowerCase());
  return found ? found.flag : '🌍';
}

export interface DetectedLocation {
  latitude: number;
  longitude: number;
  city: string;
  area: string;
  country: string;
  countryCode: string;
  flag: string;
}

export async function detectCurrentLocation(): Promise<DetectedLocation> {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition((pos) => resolve(pos.coords), reject, { timeout: 15000, enableHighAccuracy: true, maximumAge: 30000 });
      });
      return {
        latitude: coords.latitude,
        longitude: coords.longitude,
        city: 'Private',
        area: '',
        country: 'Private',
        countryCode: '',
        flag: String.fromCodePoint(0x1F30D),
      };
    }
    throw new Error('Location is unavailable in this browser. Choose a city manually.');
  }

  // Lazy load expo-location so web/non-linked environments never crash
  const Location = require('expo-location') as typeof import('expo-location');
  const existing = await Location.getForegroundPermissionsAsync();
  const permission = existing.granted || !existing.canAskAgain ? existing : await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Location permission was denied. Enable location access or choose your city manually.');
  }

  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  let city = 'Unknown City';
  let area = '';
  let country = 'Private';
  let countryCode = '';

  try {
    const places = await Location.reverseGeocodeAsync({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    });
    const place = places[0];
    if (place) {
      city = place.city || place.subregion || place.region || city;
      area = place.district || place.name || place.street || '';
      country = place.country || country;
      countryCode = (place.isoCountryCode || '').toUpperCase();
    }
  } catch {
    // Reverse geocoding can fail offline; coordinates still work for nearby search
  }

  const flag = flagForCountry(country, countryCode);
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    city,
    area,
    country,
    countryCode,
    flag,
  };
}
