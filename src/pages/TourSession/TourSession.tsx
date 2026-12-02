import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams, useHistory } from 'react-router-dom';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonSpinner,
  IonIcon,
  IonButton,
} from '@ionic/react';
import { arrowBackOutline, personOutline, calendarOutline, timeOutline, mapOutline, checkmarkCircle, navigateCircleOutline, briefcaseOutline, locationOutline, chatbubblesOutline } from 'ionicons/icons';
import { useAuth } from '../../context/AuthContext';
import { getSession, subscribeSession, cancelJoinedSession } from '../../services/sessionService';
import type { TourSession } from '../../services/sessionService';
import { getFeedback } from '../../services/feedbackService';
import type { GuideFeedbackDoc } from '../../services/feedbackService';
import { collection, documentId, onSnapshot, query, where } from 'firebase/firestore';
import { firestore } from '../../firebase';
import { GoogleMap, MarkerF, useJsApiLoader } from '@react-google-maps/api';
import { useUserLocation } from '../../services/useUserLocation';
import './TourSession.css';

// ─────────────────────────────────────────────────────────────────────────────
// Inlined below (no separate component/util files needed):
//   - resolveCoords()  — pulls { lat, lng } out of a destination doc
//   - TourStop         — shape used by the map
//   - TourStopsMap      — Google Maps map showing one pin per stop + the guide's
//                         live GPS marker (see `guideLocation` prop)
// ─────────────────────────────────────────────────────────────────────────────

const resolveCoords = (dest: any): { lat: number; lng: number } | null => {
  const lat =
    dest?.locationCoords?.lat ??
    dest?.location?.lat ??
    dest?.location?.latitude ??
    dest?.lat ??
    null;
  const lng =
    dest?.locationCoords?.lng ??
    dest?.location?.lng ??
    dest?.location?.longitude ??
    dest?.lng ??
    null;
  if (lat == null || lng == null) return null;
  return { lat: Number(lat), lng: Number(lng) };
};

interface TourStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface LiveLatLng {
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
  const googleMaps = (globalThis as typeof globalThis & {
    google?: { maps?: typeof google.maps };
  }).google?.maps;
  const { isLoaded: mapsLoaded } = useJsApiLoader({
    id: 'catour-google-maps-script',
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
  });
  const mapRef = useRef<google.maps.Map | null>(null);
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);
  const [mapsReady, setMapsReady] = useState(false);
  const points = useMemo(
    () => stops
      .map((stop) => ({ lat: stop.lat, lng: stop.lng }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng)),
    [stops],
  );

  if (points.length === 0) return null;

  const pointSignature = useMemo(
    () => points.map((point) => `${point.lat.toFixed(5)}:${point.lng.toFixed(5)}`).join('|'),
    [points],
  );
  const center = points[0];

  const fitMapToPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;

    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }

    if (!googleMaps?.LatLngBounds) return;
    const bounds = new googleMaps.LatLngBounds();
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { top: 40, bottom: 40, left: 40, right: 40 });
  }, [googleMaps, points]);

  const handleMapLoad = useCallback((map: google.maps.Map) => {
    mapRef.current = map;
    setMapsReady(true);
    fitMapToPoints();
  }, [fitMapToPoints]);

  useEffect(() => {
    let cancelled = false;

    routePolylinesRef.current.forEach((polyline) => polyline.setMap(null));
    routePolylinesRef.current = [];

    if (!mapsReady || !mapsLoaded || !routeOrigin || !routeDestination || !googleMaps?.importLibrary) return;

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
        if (!cancelled) console.warn('[TourSession] Routes API unavailable:', err);
      }
    };

    void drawRoute();
    return () => { cancelled = true; };
  }, [googleMaps, mapsLoaded, mapsReady, routeDestination, routeOrigin]);

  useEffect(() => {
    if (points.length === 0) return;
    fitMapToPoints();
  }, [fitMapToPoints, mapsReady, pointSignature, points.length]);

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

interface RouteParams {
  sessionId: string;
}

const TourSession: React.FC = () => {
  const { sessionId } = useParams<RouteParams>();
  const history = useHistory();
  const { currentUser } = useAuth();
  const { coords: userCoords } = useUserLocation();

  const [session, setSession] = useState<TourSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [joined, setJoined] = useState(false);
  const [tourTypeName, setTourTypeName] = useState<string>('');
  const [tourStops, setTourStops] = useState<TourStop[]>([]);
  const [endingRedirect, setEndingRedirect] = useState(false);
  const [myFeedback, setMyFeedback] = useState<GuideFeedbackDoc | null>(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);

  // ── Subscribe to session ──────────────────────────────────────
  useEffect(() => {
    if (!sessionId) return;

    const unsub = subscribeSession(sessionId, (data) => {
      setSession(data);
      setLoading(false);
    });

    return () => unsub();
  }, [sessionId]);

  const googleMaps = (globalThis as typeof globalThis & {
    google?: { maps?: typeof google.maps };
  }).google?.maps;

  // ── NEW: live guide location, derived from session.liveLocation ────────
  // TouristList.tsx (guide's screen) writes `liveLocation: { lat, lng,
  // updatedAt }` onto this same session doc every 5 seconds while the tour
  // is active. Since we're already subscribed to the whole session doc
  // above, this just reads that field back out — no separate listener
  // needed. `TourSession` (sessionService.ts) doesn't declare this field on
  // its type yet, so it's read via a loose cast rather than widening the
  // shared interface here.
  const guideLocation: LiveLatLng | null = (() => {
    const live = (session as any)?.liveLocation;
    if (!live || typeof live.lat !== 'number' || typeof live.lng !== 'number') return null;
    return { lat: live.lat, lng: live.lng };
  })();
  const isCheckedIn = !!currentUser && !!session?.checkedInUids?.includes(currentUser.uid);
  // The tourist can open the guide chat for any session they're on (not cancelled).
  const canOpenChat = !!currentUser && !!session && session.status !== 'Cancelled' &&
    Array.isArray(session.touristUids) && session.touristUids.includes(currentUser.uid);

  const handleBackToTourHistory = () => {
    // A QR check-in can enter this page from /scan, so browser history does
    // not necessarily contain /tour. Keep the session's back action stable.
    history.replace('/tour');
  };

  const nextStop = tourStops.find((stop) => !(session?.completedStops || []).includes(stop.id));
  const routeOrigin = session?.status === 'active' && isCheckedIn && userCoords
    ? { lat: userCoords.latitude, lng: userCoords.longitude }
    : null;

  // ── Load pinned destinations for this session's tour type ──
  // Real schema (confirmed from the admin's destinations.page.ts):
  //   tourTypes/{id}.destinations   -> string[] of destination IDs
  //   destinations/{id}.title       -> stop name
  //   destinations/{id}.locationCoords -> { lat, lng }
  // NOTE: this still assumes `session.tourTypeId` is present on the
  // TourSession type (GenerateQR.tsx already saves it when the session is
  // created — if the sessionService.ts interface doesn't declare it yet,
  // add `tourTypeId?: string` there).
  useEffect(() => {
    const tourTypeId = (session as any)?.tourTypeId as string | undefined;
    if (!tourTypeId) {
      setTourTypeName('');
      setTourStops([]);
      return;
    }

    let unsubscribeDestinations: (() => void) | null = null;
    const unsubscribeTourType = onSnapshot(
      query(collection(firestore, 'tourTypes'), where(documentId(), 'in', [tourTypeId])),
      (typeSnapshot) => {
        const typeData = typeSnapshot.docs[0]?.data() as any;
        setTourTypeName(typeData?.name || '');
        const destIds: string[] = Array.isArray(typeData?.destinations) ? typeData.destinations : [];
        unsubscribeDestinations?.();

        if (destIds.length === 0) {
          setTourStops([]);
          unsubscribeDestinations = null;
          return;
        }

        unsubscribeDestinations = onSnapshot(
          query(collection(firestore, 'destinations'), where(documentId(), 'in', destIds.slice(0, 30))),
          (destinationSnapshot) => {
            const destinationById = new Map(destinationSnapshot.docs.map((destinationDoc) => [destinationDoc.id, destinationDoc]));
            const stops: TourStop[] = destIds
              .map((destinationId) => destinationById.get(destinationId))
              .map((destinationDoc) => {
                if (!destinationDoc) return null;
                const data = destinationDoc.data() as any;
                const coords = resolveCoords(data);
                if (!coords) return null;
                return { id: destinationDoc.id, name: data.title || data.name || 'Untitled', lat: coords.lat, lng: coords.lng };
              })
              .filter((stop): stop is TourStop => stop !== null);
            setTourStops(stops);
          },
          (error) => console.error('[TourSession] Destination listener failed:', error),
        );
      },
      (error) => {
        console.error('[TourSession] Tour type listener failed:', error);
        setTourTypeName('');
        setTourStops([]);
      },
    );

    return () => {
      unsubscribeTourType();
      unsubscribeDestinations?.();
    };
  }, [session]);

  // ── Resolve registration from the session record ──────
  useEffect(() => {
    if (!session || !currentUser) return;
    setJoined(Array.isArray(session.touristUids) && session.touristUids.includes(currentUser.uid));
  }, [session, currentUser, sessionId]);

  // ── Auto-redirect to the feedback form once the guide ends the tour ──
  // Previously the only way to reach TourGuideFeedback was scanning a
  // second "feedback QR" (see extractFeedbackSessionId in Scan.tsx). That
  // meant a tourist could finish a tour and never see the feedback form
  // unless the guide handed them another QR code. Since we're already
  // subscribed live to this session (subscribeSession above), we can just
  // watch for status flipping to 'ended' and take them straight there.
  const hasRedirectedRef = React.useRef(false);
  useEffect(() => {
    if (!session || !sessionId) return;
    if (session.status !== 'ended') return;
    if (hasRedirectedRef.current) return;
    // Don't redirect the guide's own view of the session, only tourists.
    if (currentUser && session.guideId && currentUser.uid === session.guideId) return;
    if (!currentUser || !session.checkedInUids?.includes(currentUser.uid)) return;
    if (feedbackLoading) return;
    if (myFeedback) return;

    hasRedirectedRef.current = true;
    setEndingRedirect(true);

    const timer = setTimeout(() => {
      history.replace(`/feedback/${sessionId}`);
    }, 1500);

    return () => clearTimeout(timer);
  }, [session, sessionId, currentUser, history, feedbackLoading, myFeedback]);

  useEffect(() => {
    if (!session || session.status !== 'ended' || !currentUser || !isCheckedIn) return;
    let cancelled = false;
    setFeedbackLoading(true);
    getFeedback(sessionId, currentUser.uid)
      .then((feedback) => {
        if (!cancelled) setMyFeedback(feedback);
      })
      .finally(() => {
        if (!cancelled) setFeedbackLoading(false);
      });
    return () => { cancelled = true; };
  }, [currentUser, isCheckedIn, session, sessionId]);

  // ── Render helpers ──────────────────────────────────────────
  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDuration = (startTime: string, endTime?: string) => {
    const start = new Date(startTime).getTime();
    const end = endTime ? new Date(endTime).getTime() : Date.now();
    const totalMinutes = Math.max(0, Math.floor((end - start) / 60000));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  };

  if (loading) {
    return (
      <IonPage>
        <IonContent className="ts-loading">
          <IonSpinner name="crescent" />
        </IonContent>
      </IonPage>
    );
  }

  if (!session) {
    return (
      <IonPage>
        <IonContent className="ts-error">
          <p>Session not found. Please scan a valid QR code.</p>
          <IonButton onClick={() => history.push('/home')}>Go Home</IonButton>
        </IonContent>
      </IonPage>
    );
  }

  const guideProfile = session.guideProfile;
  const guideAddress = [guideProfile?.address, guideProfile?.barangay, guideProfile?.district, guideProfile?.city, guideProfile?.region]
    .filter(Boolean)
    .join(', ');
  const guideBirthdate = guideProfile?.birthdate || guideProfile?.dateOfBirth;

  const statusText = session.status === 'pending'
    ? 'Not started'
    : session.status === 'active'
      ? 'Active'
      : session.status === 'Cancelled'
        ? 'Cancelled'
        : 'Ended';

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="ts-header">
          <IonButtons slot="start">
              <IonButton
                fill="clear"
                onClick={handleBackToTourHistory}
                aria-label="Back to tour history"
              >
                <IonIcon icon={arrowBackOutline} />
              </IonButton>
          </IonButtons>
          <IonTitle>Tour Session</IonTitle>
          {canOpenChat && (
            <IonButtons slot="end">
              <IonButton
                className="ts-chat-btn"
                onClick={() => history.push(`/tour-chat/${sessionId}`)}
                aria-label="Chat with your guide"
              >
                <IonIcon icon={chatbubblesOutline} />
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
      </IonHeader>


      <IonContent className="ts-content">
        {/* Session info */}
        <div className="ts-hero">
          <h1>{session.tourTypeName || 'Tour Session'}</h1>
          <p className="ts-destination">{session.destinationName}</p>
          <p className="ts-guide">
            <span className="ts-guide-avatar">
              {session.guidePhotoUrl ? (
                <img src={session.guidePhotoUrl} alt={session.guideName} />
              ) : (
                <IonIcon icon={personOutline} />
              )}
            </span>
            <span>Tour Guide Profile: {session.guideName}</span>
          </p>
          <div className="ts-guide-details">
            <span><IonIcon icon={briefcaseOutline} /> Age: {guideProfile?.age || 'Not provided'}</span>
            <span><IonIcon icon={calendarOutline} /> Birthday: {guideBirthdate || 'Not provided'}</span>
            <span><IonIcon icon={locationOutline} /> Address: {guideAddress || 'Not provided'}</span>
            <span><IonIcon icon={personOutline} /> Nationality: {guideProfile?.nationality || 'Not provided'}</span>
          </div>
          <div className="ts-datetime">
            <span><IonIcon icon={calendarOutline} /> {formatDate(session.startTime)}</span>
            <span><IonIcon icon={timeOutline} /> {formatTime(session.startTime)}</span>
            <span><IonIcon icon={timeOutline} /> {formatDuration(session.startTime, session.endTime)}</span>
          </div>
        </div>

        {/* Pinned destinations for this tour + guide's live location */}
        {isCheckedIn && (tourStops.length > 0 || guideLocation) && (
          <div className="ts-section">
            <div className="ts-section-title">
              <IonIcon icon={mapOutline} />
              <span>Tour Stops{tourTypeName ? ` — ${tourTypeName}` : ''}</span>
            </div>

            {/* NEW — live indicator, only shown while the guide is actively
                sharing location (session.status === 'active' and a fix has
                come in). */}
            {guideLocation && session.status === 'active' && (
              <p className="ts-live-indicator">
                <IonIcon icon={navigateCircleOutline} />
                <span>Guide's location is live</span>
              </p>
            )}

            <TourStopsMap
              stops={tourStops}
              guideLocation={guideLocation}
              routeOrigin={routeOrigin}
              routeDestination={nextStop ? { lat: nextStop.lat, lng: nextStop.lng } : null}
            />

            {tourStops.length > 0 && (
              <ul className="ts-stops-list">
                {tourStops.map((stop, i) => {
                  const isVisited = (session?.completedStops || []).includes(stop.id);
                  return (
                    <li key={stop.id || `${stop.name}-${i}`} className={isVisited ? 'ts-stop-visited' : ''}>
                      {isVisited && <IonIcon icon={checkmarkCircle} className="ts-stop-check" />}
                      {stop.name}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Status */}
        <div className="ts-status">
          {session.status === 'pending' ? (
            <span className="ts-status-Notstarted">● Not started</span>
          ) : session.status === 'active' ? (
            <span className="ts-status-active">● The session is started</span>
          ) : session.status === 'Cancelled' ? (
            <span className="ts-status-ended">● The session was cancelled</span>
          ) : (
            <span className="ts-status-ended">● The session is ended</span>
          )}
          {session.status === 'Cancelled' && (
            <p style={{ marginTop: '10px', color: '#b91c1c', lineHeight: 1.5 }}>
              <strong>Reason:</strong> {session.cancelReason || 'No reason provided'}
            </p>
          )}
          {!endingRedirect && session.status === 'ended' && (
            myFeedback ? (
              <div className="ts-my-feedback">
                <strong>Your Feedback</strong>
                <div className="ts-my-feedback-rating">{'★'.repeat(myFeedback.rating)}{'☆'.repeat(5 - myFeedback.rating)}</div>
                <p>{myFeedback.comment || 'No comment provided.'}</p>
              </div>
            ) : (
              <p className="ts-redirect-msg">
                <IonSpinner name="crescent" /> Taking you to the feedback form…
              </p>
            )
          )}
        </div>

        {/* Leave Session button - only show for pending sessions where user is joined */}
        {joined && session.status === 'pending' && currentUser && (
          <div style={{ padding: '16px' }}>
            <IonButton
              expand="block"
              fill="outline"
              color="danger"
              onClick={async () => {
                if (!currentUser || !sessionId) return;
                const reason = prompt('Please provide a reason for leaving this tour:');
                if (!reason?.trim()) return;
                try {
                  await cancelJoinedSession(sessionId, currentUser.uid, reason.trim());
                  history.replace('/home');
                } catch (err: any) {
                  alert(err.message || 'Could not leave this tour.');
                }
              }}
            >
              Leave Session
            </IonButton>
          </div>
        )}

      </IonContent>
    </IonPage>
  );
};

export default TourSession;