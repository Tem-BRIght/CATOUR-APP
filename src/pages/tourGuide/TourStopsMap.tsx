import React, { useState, useEffect, useRef } from 'react';
import { DirectionsRenderer, LoadScript, GoogleMap, MarkerF } from '@react-google-maps/api';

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

const TourStopsMap: React.FC<{
  stops: TourStop[];
  guideLocation?: LiveLatLng | null;
  routeOrigin?: LiveLatLng | null;
  routeDestination?: LiveLatLng | null;
  height?: number;
}> = ({ stops, guideLocation, routeOrigin, routeDestination, height = 200 }) => {
  const mapRef = useRef<google.maps.Map | null>(null);
  const [directions, setDirections] = useState<google.maps.DirectionsResult | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const points = [
    ...stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
    ...(guideLocation ? [guideLocation] : []),
  ].filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));

  if (points.length === 0) return null;

  const center = points[0];
  const fitMapToPoints = () => {
    const map = mapRef.current;
    if (!map) return;

    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { top: 40, bottom: 40, left: 40, right: 40 });
  };

  const handleMapLoad = (map: google.maps.Map) => {
    mapRef.current = map;
    setMapsReady(true);
    fitMapToPoints();
  };

  // Only use DirectionsService after Google Maps API has fully loaded
  useEffect(() => {
    if (!mapsReady || !routeOrigin || !routeDestination) {
      setDirections(null);
      return;
    }

    // Wait a tick to ensure google.maps is fully available
    const timer = setTimeout(() => {
      if (!window.google?.maps?.DirectionsService) {
        setDirections(null);
        return;
      }

      try {
        const directionsService = new google.maps.DirectionsService();
        directionsService.route(
          {
            origin: routeOrigin,
            destination: routeDestination,
            travelMode: google.maps.TravelMode.WALKING,
          },
          (result, status) => {
            if (status === google.maps.DirectionsStatus.OK && result) setDirections(result);
            else setDirections(null);
          }
        );
      } catch (err) {
        console.warn('[TourStopsMap] DirectionsService not available:', err);
        setDirections(null);
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [mapsReady, routeOrigin?.lat, routeOrigin?.lng, routeDestination?.lat, routeDestination?.lng]);

  useEffect(() => {
    fitMapToPoints();
  }, [points.map((point) => `${point.lat.toFixed(5)}:${point.lng.toFixed(5)}`).join('|')]);

  return (
    <div className="tsm-map-wrap" style={{ height }}>
      <LoadScript googleMapsApiKey={import.meta.env.VITE_GOOGLE_MAPS_API_KEY}>
        <GoogleMap
          key={points.map((point) => `${point.lat.toFixed(5)}:${point.lng.toFixed(5)}`).join('|')}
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
          {directions && <DirectionsRenderer directions={directions} options={{ suppressMarkers: true }} />}
          {stops.map((stop, i) => (
            <MarkerF
              key={stop.id || `${stop.name}-${i}`}
              position={{ lat: stop.lat, lng: stop.lng }}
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
      </LoadScript>
    </div>
  );
};

export default TourStopsMap;
