import React, { useEffect, useState } from 'react';
import { useHistory } from 'react-router-dom';
import {
  IonButton, IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonPage,
  IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToast, IonToolbar,
} from '@ionic/react';
import {
  arrowBackOutline, calendarClearOutline, checkmarkCircleOutline, listOutline,
  qrCodeOutline, refreshOutline, timeOutline,
} from 'ionicons/icons';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { firestore } from '../../firebase';
import { useAuth } from '../../context/AuthContext';
import { getOrCreateSessionForSessionSetSlot } from '../../services/sessionService';
import './GenerateQR.css';

type TourType = { id: string; name: string };
type Slot = { setId: string; slotId: string; tourTypeId: string; date: string; startTime: string; endTime: string; maxSpots?: number; sessionCount?: number; bookedCount?: number };

const normalizeDateValue = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const d = new Date(trimmed);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
    return trimmed;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return '';
};

const isSlotWithinQrWindow = (slot: Slot, now: number) => {
  const startMs = new Date(`${slot.date}T${slot.startTime}:00`).getTime();
  const startDate = new Date(`${slot.date}T${slot.startTime}:00`);
  const endDate = new Date(`${slot.date}T${slot.endTime}:00`);
  if (endDate <= startDate) endDate.setDate(endDate.getDate() + 1);
  const endMs = endDate.getTime();

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;

  // Keep all valid, non-expired slots visible and allow QR generation until
  // the slot's end time actually passes.
  return now <= endMs;
};

const getSlotCapacity = (slot: any) => {
  const maxSpots = Number(slot?.maxSpots ?? 10);
  const sessionCount = Number(slot?.sessionCount ?? slot?.bookedCount ?? slot?.joinedUserIds?.length ?? 0);
  return { maxSpots, sessionCount };
};

const buildQRUrl = (data: string) =>
  `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(data)}&color=0d2f6e&bgcolor=ffffff&ecc=H&margin=10`;

const GenerateQR: React.FC = () => {
  const history = useHistory();
  const { currentUser } = useAuth();
  const [tourTypes, setTourTypes] = useState<TourType[]>([]);
  const [selectedTourTypeId, setSelectedTourTypeId] = useState('');
  const [slotsToday, setSlotsToday] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [nextSlot, setNextSlot] = useState<Slot | null>(null);
  const [destinationId, setDestinationId] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [hasSlotToday, setHasSlotToday] = useState(false);
  const [allSlotsExpiredToday, setAllSlotsExpiredToday] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [expiresIn, setExpiresIn] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');

  // A QR has been generated once we hold a session id + image. Until then the
  // card must show a neutral "generate me" placeholder — never the expired
  // state, which is only meaningful for a QR whose countdown has run out.
  const hasGeneratedQr = !!sessionId && !!qrUrl;
  const isExpired = hasGeneratedQr && expiresIn === 0;

  const clearQrState = () => {
    setSessionId('');
    setQrUrl('');
    setExpiresIn(0);
  };

  const selectSlot = (slot: Slot) => {
    setSelectedSlot(slot);
    clearQrState();
  };

  useEffect(() => {
    if (!currentUser) return;
    let guideData: Record<string, any> | null = null;
    let setData: Array<{ id: string; data: Record<string, any> }> = [];
    let typeData: TourType[] = [];
    let slotData = new Map<string, Array<{ id: string; data: Record<string, any> }>>();
    const slotUnsubscribes = new Map<string, () => void>();

    const rebuild = () => {
      if (!guideData) return;
      setDestinationId(guideData.assignedDestId || '');
      setDestinationName(guideData.assignedDestName || '');

      const resolvedTypeIds = setData.map((item) => String(item.data.tourTypeId || '')).filter(Boolean);
      const availableTypes = resolvedTypeIds.length
        ? typeData.filter((type) => resolvedTypeIds.includes(type.id))
        : typeData;
      setTourTypes(availableTypes);
      if (!sessionId && !availableTypes.some((type) => type.id === selectedTourTypeId)) {
        setSelectedTourTypeId(availableTypes[0]?.id || '');
      }

      const setSlots = setData.flatMap((setItem) => (slotData.get(setItem.id) || []).map((slotItem) => ({
        setId: setItem.id,
        slotId: slotItem.id,
        tourTypeId: String(setItem.data.tourTypeId || ''),
        ...slotItem.data,
      })));
        const normalizedSlots: Slot[] = setSlots
          .map((slot: any) => {
            const { maxSpots, sessionCount } = getSlotCapacity(slot);
            const date = normalizeDateValue(slot?.date ?? slot?.tourDate);
            const startTime = slot?.startTime || '00:00';
            const endTime = slot?.endTime || '23:59';
            if (!date || !startTime || !endTime) return null;
            if (sessionCount >= maxSpots) return null;
            return {
              setId: slot.setId,
              slotId: slot.slotId,
              tourTypeId: slot.tourTypeId,
              date,
              startTime,
              endTime,
              maxSpots,
              sessionCount,
            };
          })
          .filter(Boolean) as Slot[];

        const sortedSlots = normalizedSlots.sort((a, b) => {
          const dateCompare = (a.date || '').localeCompare(b.date || '');
          if (dateCompare !== 0) return dateCompare;
          return (a.startTime || '').localeCompare(b.startTime || '');
        });

        const now = Date.now();
        const today = new Date().toLocaleDateString('en-CA');
        const activeSlots = sortedSlots.filter((slot) => {
          const startDate = new Date(`${slot.date}T${slot.startTime}:00`);
          const endDate = new Date(`${slot.date}T${slot.endTime}:00`);
          if (endDate <= startDate) endDate.setDate(endDate.getDate() + 1);
          const endDateString = endDate.toLocaleDateString('en-CA');
          const isTodaySlot = slot.date === today || endDateString === today;
          return isTodaySlot && isSlotWithinQrWindow(slot, now);
        });

        if (activeSlots.length > 0 && !sessionId) {
          const firstActive = {
            ...activeSlots[0],
            date: activeSlots[0].date,
            startTime: activeSlots[0].startTime || '00:00',
            endTime: activeSlots[0].endTime || '23:59',
          };
          setNextSlot(firstActive);
          setSelectedSlot(firstActive);
          if (firstActive.tourTypeId) setSelectedTourTypeId(firstActive.tourTypeId);
          setSlotsToday(activeSlots);
          setHasSlotToday(true);
          setAllSlotsExpiredToday(false);
        } else if (!sessionId) {
          setNextSlot(null);
          setSelectedSlot(null);
          setSlotsToday([]);
          setHasSlotToday(false);
          setAllSlotsExpiredToday(sortedSlots.length > 0);
        }
      setIsLoading(false);
    };

    const unsubscribeGuide = onSnapshot(doc(firestore, 'tourGuides', currentUser.uid), (snapshot) => {
      guideData = snapshot.exists() ? snapshot.data() : null;
      if (!guideData) setToastMsg('Guide profile not found.');
      rebuild();
    }, (error) => console.error('Failed to listen for guide profile updates:', error));
    const unsubscribeSets = onSnapshot(query(
      collection(firestore, 'tourSessionSets'),
      where('guideId', '==', currentUser.uid),
      where('status', '==', 'published'),
    ), (snapshot) => {
      setData = snapshot.docs.map((setDoc) => ({ id: setDoc.id, data: setDoc.data() }));
      const activeSetIds = new Set(setData.map((setItem) => setItem.id));
      slotUnsubscribes.forEach((unsubscribe, setId) => {
        if (!activeSetIds.has(setId)) {
          unsubscribe();
          slotUnsubscribes.delete(setId);
          slotData.delete(setId);
        }
      });
      setData.forEach((setItem) => {
        if (slotUnsubscribes.has(setItem.id)) return;
        const unsubscribe = onSnapshot(collection(firestore, 'tourSessionSets', setItem.id, 'slots'), (slotSnapshot) => {
          slotData.set(setItem.id, slotSnapshot.docs.map((slotDoc) => ({ id: slotDoc.id, data: slotDoc.data() })));
          rebuild();
        }, (error) => console.error('Failed to listen for session slots:', error));
        slotUnsubscribes.set(setItem.id, unsubscribe);
      });
      rebuild();
    }, (error) => console.error('Failed to listen for published session sets:', error));
    const unsubscribeTypes = onSnapshot(collection(firestore, 'tourTypes'), (snapshot) => {
      typeData = snapshot.docs.map((typeDoc) => ({ id: typeDoc.id, name: typeDoc.data().name || 'Unnamed' }));
      rebuild();
    }, (error) => console.error('Failed to listen for tour types:', error));

    return () => {
      unsubscribeGuide();
      unsubscribeSets();
      unsubscribeTypes();
      slotUnsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [currentUser]);

  const generateQR = async () => {
    const activeSlot = selectedSlot || nextSlot;
    if (!currentUser || !activeSlot || !selectedTourTypeId || !destinationId) return;
    const selectedType = tourTypes.find((type) => type.id === activeSlot.tourTypeId);
    if (!selectedType) return;
    setIsLoading(true);
    try {
      const session = await getOrCreateSessionForSessionSetSlot({
        setId: activeSlot.setId,
        slotId: activeSlot.slotId,
        markQrGenerated: true,
      });
      setSessionId(session.id);
      setQrUrl(buildQRUrl(session.id));
      const endMs = new Date(session.endTime || `${activeSlot.date}T${activeSlot.endTime}:00`).getTime();
      setExpiresIn(Math.max(0, Math.floor((endMs - Date.now()) / 1000)));
    } catch (err) {
      console.error('Failed to generate QR:', err);
      setToastMsg('Failed to create session. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // REMOVED: Auto-generating QR on page load was creating unwanted sessions.
  // QR is now only generated when user clicks 'Generate QR' or 'Refresh QR'.

  useEffect(() => {
    const interval = setInterval(() => setExpiresIn((prev) => (prev <= 1 ? 0 : prev - 1)), 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const remainingSeconds = (seconds % 60).toString().padStart(2, '0');
    return hours ? `${hours}:${minutes}:${remainingSeconds}` : `${minutes}:${remainingSeconds}`;
  };

  return <IonPage>
    <IonHeader className="ion-no-border"><IonToolbar className="generate-header">
      <div onClick={() => history.goBack()} className="gen-back-button"><IonIcon icon={arrowBackOutline} /></div>
      <IonTitle className="generate-title">GENERATE QR</IonTitle>
    </IonToolbar></IonHeader>
    <IonContent className="generate-content"><div className="generate-wrapper">
      <div className="gen-instruction"><p>Select a tour type, then share the QR code with your tourists.</p></div>
      {!hasSlotToday ? <div className="qr-card"><div className="qr-expired-overlay"><IonIcon icon={calendarClearOutline} />
        <p>{allSlotsExpiredToday ? 'No tours available today' : 'No active tour'}</p><span>{allSlotsExpiredToday ? 'This tour slot has already ended.' : 'QR is available until the tour ends.'}</span>
      </div></div> : <>
        <div className="slot-selector">
          {slotsToday.map((slot) => {
            const selected = selectedSlot?.date === slot.date && selectedSlot?.startTime === slot.startTime && selectedSlot?.endTime === slot.endTime;
            return (
              <button
                key={`${slot.date}-${slot.startTime}-${slot.endTime}`}
                type="button"
                onClick={() => selectSlot(slot)}
                className={`slot-btn${selected ? ' slot-btn--selected' : ''}`}
              >
                {slot.startTime} - {slot.endTime}
              </button>
            );
          })}
        </div>

        <IonItem lines="none"><IonLabel>Tour Type</IonLabel><IonSelect value={selectedTourTypeId} onIonChange={(event) => {
          const nextTypeId = event.detail.value;
          setSelectedTourTypeId(nextTypeId);
          const match = slotsToday.find((slot) => slot.tourTypeId === nextTypeId) || null;
          setSelectedSlot(match);
          clearQrState();
        }}>
          {tourTypes.map((type) => <IonSelectOption key={type.id} value={type.id}>{type.name}</IonSelectOption>)}
        </IonSelect></IonItem>
        <div className={`qr-card ${isExpired ? 'expired' : ''}`}><div className="qr-card-inner">
          {isLoading ? <div className="qr-loading"><IonSpinner name="crescent" /><p>Generating QR...</p></div>
            : isExpired ? <div className="qr-expired-overlay"><IonIcon icon={timeOutline} /><p>QR Expired</p><span>This tour session has ended.</span></div>
            : !hasGeneratedQr ? <div className="qr-empty-overlay"><IonIcon icon={qrCodeOutline} /><p>No QR code yet</p><span>Tap “Generate QR Code” and share it with your tourists.</span></div>
            : <img src={qrUrl} alt="Session QR Code" className="qr-image" />}
        </div>{hasGeneratedQr && !isLoading && <div className={`qr-timer ${expiresIn <= 300 ? 'warning' : ''} ${isExpired ? 'expired-timer' : ''}`}><IonIcon icon={timeOutline} /><span>{isExpired ? 'Tour ended' : `Ends in ${formatTime(expiresIn)}`}</span></div>}</div>
        {!isLoading && sessionId && <div className="session-badge"><IonIcon icon={checkmarkCircleOutline} /><span>Session ID: {sessionId}</span></div>}
        {!sessionId && !isLoading ? (
          <IonButton expand="block" className="view-list-btn" onClick={generateQR} disabled={!selectedSlot && !nextSlot}><IonIcon icon={qrCodeOutline} slot="start" />Generate QR Code</IonButton>
        ) : (
          <>
            <IonButton expand="block" className="view-list-btn" routerLink={`/tourguide/list/${sessionId}`} disabled={!sessionId || isLoading || isExpired}><IonIcon icon={listOutline} slot="start" />{isExpired ? 'Tour Ended' : 'View List'}</IonButton>
            <IonButton expand="block" fill="outline" className="view-list-btn refresh-btn" onClick={generateQR} disabled={isExpired || isLoading}><IonIcon icon={refreshOutline} slot="start" />Refresh QR</IonButton>
          </>
        )}
      </>}
    </div></IonContent>
    <IonToast isOpen={!!toastMsg} message={toastMsg} duration={3000} position="bottom" onDidDismiss={() => setToastMsg('')} />
  </IonPage>;
};

export default GenerateQR;
