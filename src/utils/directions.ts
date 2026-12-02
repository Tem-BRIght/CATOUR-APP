export type RouteMode = 'walking' | 'driving';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null) return null;
  return value as Record<string, unknown>;
};

const readNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const readNumberFromObject = (obj: unknown, keys: string[]): number | null => {
  const record = asRecord(obj);
  if (!record) return null;

  for (const key of keys) {
    const value = readNumber(record[key]);
    if (value !== null) return value;
  }

  return null;
};

export const resolveDestinationCoordinates = (destination: unknown): Coordinates | null => {
  const source = asRecord(destination);
  if (!source) return null;

  const lat =
    readNumberFromObject(source.location, ['lat', 'latitude']) ??
    readNumberFromObject(source.locationCoords, ['lat', 'latitude']) ??
    readNumberFromObject(source, ['lat', 'latitude']) ??
    null;

  const lng =
    readNumberFromObject(source.location, ['lng', 'longitude']) ??
    readNumberFromObject(source.locationCoords, ['lng', 'longitude']) ??
    readNumberFromObject(source, ['lng', 'longitude']) ??
    null;

  if (lat == null || lng == null) return null;

  return { lat, lng };
};

export const getTravelModeValue = (mode: RouteMode): google.maps.TravelMode => {
  const googleMaps = (globalThis as typeof globalThis & {
    google?: { maps?: typeof google.maps };
  }).google?.maps;

  const walkingMode: google.maps.TravelMode = googleMaps?.TravelMode?.WALKING ?? 'WALKING';
  const drivingMode: google.maps.TravelMode = googleMaps?.TravelMode?.DRIVING ?? 'DRIVING';

  return mode === 'walking' ? walkingMode : drivingMode;
};

export const buildDirectionsRequest = (
  origin: GeoCoordinates | { lat: number; lng: number },
  destination: Coordinates,
  mode: RouteMode,
): google.maps.DirectionsRequest => {
  const normalizedOrigin = 'latitude' in origin
    ? { lat: origin.latitude, lng: origin.longitude }
    : { lat: origin.lat, lng: origin.lng };

  const googleMaps = (globalThis as typeof globalThis & {
    google?: { maps?: typeof google.maps };
  }).google?.maps;

  return {
    origin: normalizedOrigin,
    destination,
    travelMode: getTravelModeValue(mode),
    unitSystem: googleMaps?.UnitSystem?.METRIC ?? 'METRIC',
  };
};
