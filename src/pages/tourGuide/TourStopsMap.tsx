import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { GoogleMap, MarkerF, useJsApiLoader } from '@react-google-maps/api';

export interface TourStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface LiveLatLng {
  lat: number;
  lng: number;
}

const DESTINATION_PIN_SVG = `
<svg width="40" height="50" viewBox="0 0 40 50" xmlns="http://www.w3.org/2000/svg">
  <path d="M20 1C9.5 1 1 9.4 1 19.7 1 33.6 20 49 20 49s19-15.4 19-29.3C39 9.4 30.5 1 20 1z" fill="#1555ad" stroke="#ffffff" stroke-width="2.5"/>
  <circle cx="20" cy="19.5" r="9" fill="#ffffff"/>
  <path d="M20 14.2c-2.8 0-5 2.2-5 5 0 3.7 5 9 5 9s5-5.3 5-9c0-2.8-2.2-5-5-5zm0 6.8a1.8 1.8 0 110-3.6 1.8 1.8 0 010 3.6z" fill="#1555ad"/>
</svg>`.trim();

const DESTINATION_PIN_ICON = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(DESTINATION_PIN_SVG)}`;

export const safeLatLngBounds = (
  googleMaps: typeof google.maps | undefined,
): google.maps.LatLngBounds | null => {
  if (!googleMaps?.LatLngBounds) return null;
  return new googleMaps.LatLngBounds();
};

const TourStopsMap: React.FC<{
  stops: TourStop[];
  guideLocation?: LiveLatLng | null;
  routeOrigin?: LiveLatLng | null;
  routeDestination?: LiveLatLng | null;
  height?: number;
}> = ({ stops, guideLocation, routeOrigin, routeDestination, height = 200 }) => {
  const googleMaps = (globalThis as typeof globalThis & {
    google?: { maps?: typeof google.maps };
  }).google?.maps;
  const { isLoaded: mapsLoaded } = useJsApiLoader({
    id: 'catour-google-maps-script',
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
  });
  const mapRef = useRef<google.maps.Map | null>(null);
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const points = useMemo(
    () => stops
      .map((stop) => ({ lat: stop.lat, lng: stop.lng }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng)),
    [stops],
  );
  const pointSignature = useMemo(
    () => points.map((point) => `${point.lat.toFixed(5)}:${point.lng.toFixed(5)}`).join('|'),
    [points],
  );
  const center = points[0] ?? { lat: 0, lng: 0 };
  const fitMapToPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;

    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }

    const bounds = safeLatLngBounds(googleMaps);
    if (!bounds) return;
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { top: 40, bottom: 40, left: 40, right: 40 });
  }, [googleMaps, points]);

  const handleMapLoad = useCallback((map: google.maps.Map) => {
    mapRef.current = map;
    setMapReady(true);
    fitMapToPoints();
  }, [fitMapToPoints]);

  useEffect(() => {
    let cancelled = false;

    routePolylinesRef.current.forEach((polyline) => polyline.setMap(null));
    routePolylinesRef.current = [];

    if (!mapReady || !mapsLoaded || !routeOrigin || !routeDestination || !googleMaps?.importLibrary) return;

    const drawRoute = async () => {
      try {
        const routesLibrary = await googleMaps.importLibrary('routes') as unknown as {
          Route?: {
            computeRoutes: (request: Record<string, unknown>) => Promise<{ routes?: Array<{ createPolylines: () => google.maps.Polyline[] }> }>;
          };
        };
        const Route = routesLibrary.Route;
        if (!Route) return;

        const result = await Route.computeRoutes({
          origin: routeOrigin,
          destination: routeDestination,
          travelMode: 'WALKING',
          fields: ['path'],
        });
        if (cancelled || !result.routes?.[0]) return;

        routePolylinesRef.current = result.routes[0].createPolylines();
        routePolylinesRef.current.forEach((polyline) => {
          polyline.setOptions({ strokeColor: '#1683e8', strokeOpacity: 0.9, strokeWeight: 4 });
          polyline.setMap(mapRef.current);
        });
      } catch (err) {
        if (!cancelled) console.warn('[TourStopsMap] Routes API unavailable:', err);
      }
    };

    void drawRoute();
    return () => { cancelled = true; };
  }, [googleMaps, mapReady, mapsLoaded, routeDestination, routeOrigin]);

  useEffect(() => {
    if (points.length === 0) return;
    fitMapToPoints();
  }, [fitMapToPoints, mapsLoaded, points.length, pointSignature]);

  if (points.length === 0) return null;

  return (
    <div className="tsm-map-wrap" style={{ height }}>
      {mapsLoaded && (
        <GoogleMap
          mapContainerStyle={{ height: '100%', width: '100%' }}
          center={center}
          zoom={14}
          options={{
            disableDefaultUI: true,
            zoomControl: true,
            streetViewControl: false,
            fullscreenControl: false,
          }}
          onLoad={handleMapLoad}
        >
          {stops.map((stop, i) => (
            <MarkerF
              key={stop.id || `${stop.name}-${i}`}
              position={{ lat: stop.lat, lng: stop.lng }}
              icon={googleMaps ? {
                url: DESTINATION_PIN_ICON,
                scaledSize: new googleMaps.Size(38, 48),
                anchor: new googleMaps.Point(19, 46),
              } : undefined}
              label={{ text: String(i + 1), color: '#ffffff', fontWeight: '700' }}
              title={stop.name}
            />
          ))}
          {guideLocation && (
            <MarkerF
              position={guideLocation}
              icon={{
                path: 0,
                scale: 8,
                fillColor: '#0d2f6e',
                fillOpacity: 1,
                strokeColor: '#ffffff',
                strokeWeight: 3,
              }}
              title="Guide location"
            />
          )}
        </GoogleMap>
      )}
    </div>
  );
};

export default TourStopsMap;
