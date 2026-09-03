export type RouteMode = 'walking' | 'driving';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

export const resolveDestinationCoordinates = (destination: any): Coordinates | null => {
  const lat =
    destination?.location?.lat ??
    destination?.locationCoords?.lat ??
    destination?.location?.latitude ??
    destination?.lat ??
    null;

  const lng =
    destination?.location?.lng ??
    destination?.locationCoords?.lng ??
    destination?.location?.longitude ??
    destination?.lng ??
    null;

  if (lat == null || lng == null) return null;

  return { lat: Number(lat), lng: Number(lng) };
};

export const getTravelModeValue = (mode: RouteMode): google.maps.TravelMode => {
  return mode === 'walking'
    ? 'WALKING' as google.maps.TravelMode
    : 'DRIVING' as google.maps.TravelMode;
};

export const buildDirectionsRequest = (
  origin: GeoCoordinates | { lat: number; lng: number },
  destination: Coordinates,
  mode: RouteMode,
): google.maps.DirectionsRequest => {
  const normalizedOrigin = 'latitude' in origin
    ? { lat: origin.latitude, lng: origin.longitude }
    : { lat: origin.lat, lng: origin.lng };

  return {
    origin: normalizedOrigin,
    destination,
    travelMode: getTravelModeValue(mode),
    unitSystem: google.maps.UnitSystem.METRIC,
  };
};
