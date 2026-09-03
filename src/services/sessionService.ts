// src/services/sessionService.ts
// ─────────────────────────────────────────────────────────────────────────────
// Manages tour sessions stored in Firestore.
//
// Collection path:  sessions/{sessionId}
//
// ── ID FORMAT ─────────────────────────────────────────────────────────────
// Session (and mirrored booking) IDs are now human-readable sequence codes:
//
//     TOUR-2026-0000-0001
//     TOUR-{year}-{8-digit zero-padded counter, split into two groups of 4}
//
// The counter resets every calendar year and lives in:
//     counters/tourSessions_{year}   →  { count: number }
//
// It's incremented atomically inside a Firestore transaction
// (generateSequentialTourId), so two guides generating a QR at the same
// instant can never collide on the same ID.
//
// IMPORTANT: because the doc ID is no longer derived from
// (guideId + date + startTime) like the old buildSlotSessionId() scheme was,
// getOrCreateSessionForSlot() now looks up an existing session by
// guideId + startTime with a Firestore query instead of guessing the ID.
// This keeps "re-generate QR for the same slot" idempotent (no duplicate
// pending sessions) even though the ID itself is now sequential, not derived.
// ─────────────────────────────────────────────────────────────────────────────

import {
  collection, doc, documentId, getDoc, setDoc, updateDoc, deleteDoc, addDoc, arrayUnion,
  onSnapshot, serverTimestamp, Unsubscribe,
  query, where, getDocs, runTransaction,
  Timestamp,
} from 'firebase/firestore';
import { firestore } from '../firebase';
import { createNotification } from './notificationsService';
import { getUserProfile } from './userProfileService';
import { isPermissionDeniedError } from './firebaseUtils';

async function getSessionProfile(uid: string) {
  try {
    return await getUserProfile(uid);
  } catch (error) {
    // Session records already contain fallback tourist details; private profiles may be unreadable.
    if (isPermissionDeniedError(error)) return null;
    throw error;
  }
}

/**
 * batchGetSessionProfiles
 * Fetches multiple user profiles in a single Firestore `in` query,
 * avoiding the N+1 pattern of calling getSessionProfile() per tourist.
 * Firestore limits `in` queries to 30 items, so this batches automatically.
 * Returns a Map<uid, profile> for O(1) lookups.
 */
async function batchGetSessionProfiles(
  uids: string[]
): Promise<Map<string, any>> {
  const uniqueUids = [...new Set(uids.filter(Boolean))];
  if (uniqueUids.length === 0) return new Map();

  const profileMap = new Map<string, any>();

  // Firestore `in` queries are limited to 30 items per batch
  const BATCH_SIZE = 30;
  for (let i = 0; i < uniqueUids.length; i += BATCH_SIZE) {
    const batch = uniqueUids.slice(i, i + BATCH_SIZE);
    try {
      const snap = await getDocs(
        query(collection(firestore, 'users'), where(documentId(), 'in', batch))
      );
      snap.docs.forEach((doc) => {
        profileMap.set(doc.id, doc.data());
      });
    } catch (error) {
      // If the batch query fails (e.g., permission denied), fall back to
      // individual fetches for this batch so we still get whatever we can.
      if (isPermissionDeniedError(error)) {
        await Promise.all(
          batch.map(async (uid) => {
            const profile = await getSessionProfile(uid);
            if (profile) profileMap.set(uid, profile);
          })
        );
      } else {
        throw error;
      }
    }
  }

  return profileMap;
}

// ── Offline cache for joined sessions (localStorage) ─────────────────────────
const CACHE_KEY_JOINED_SESSIONS_PREFIX = 'catour:cache:sessions:joined:';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

interface SessionCacheEnvelope {
  data: TourSession[];
  cachedAt: number;
}

function cacheJoinedSessions(uid: string, sessions: TourSession[]): void {
  try {
    const envelope: SessionCacheEnvelope = { data: sessions, cachedAt: Date.now() };
    localStorage.setItem(`${CACHE_KEY_JOINED_SESSIONS_PREFIX}${uid}`, JSON.stringify(envelope));
  } catch {
    // localStorage full or unavailable — degrade silently
  }
}

function getCachedJoinedSessions(uid: string): TourSession[] | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_JOINED_SESSIONS_PREFIX}${uid}`);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as SessionCacheEnvelope;
    if (Date.now() - envelope.cachedAt > CACHE_MAX_AGE_MS) return null;
    return envelope.data;
  } catch {
    return null;
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Tourist {
  uid?: string;
  name?: string;
  email?: string;
  joinedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  status?: 'Joined' | 'Checked-In' | 'Cancelled';
  cancelledAt?: string;
  cancelReason?: string;
  gender?: string;
  nationality?: string;
  religion?: string;
  dateOfBirth?: string;
  address?: string;
  age?: number | string;
  birthMonth?: string;
}

export interface VisitedStop {
  destinationId: string;
  destinationName: string;
  visitedAt: string;
  touristUids: string[];
  tourists: Tourist[];
}

export interface TourGuideProfile {
  firstName?: string;
  lastName?: string;
  age?: number | string;
  birthdate?: number | string;
  dateOfBirth?: string;
  address?: string;
  region?: string;
  city?: string;
  district?: string;
  barangay?: string;
  nationality?: string;
  photoUrl?: string;
  img?: string;
}

export interface TourSession {
  id: string;
  setId?: string;
  slotId?: string;
  sourceSessionId?: string;
  destinationId: string;
  destinationName: string;
  itinerary?: string[];
  tourTypeId?: string;       // ← links session to a tourTypes/{id} doc
  tourTypeName?: string;     // ← e.g. "Heritage Walk", "Food Tour"
  guideId: string;
  guideName: string;
  guidePhotoUrl?: string;
  guideProfile?: TourGuideProfile;
  startTime: string;        // ISO string
  endTime?: string;
  slotKey?: string;         // ← deterministic key: guideId::date::startTime (used for preventing duplicate sessions)
  tourists: Tourist[];
  // Mirrors tourists[].map(t => t.uid) as a flat string array. Firestore
  // can't do `array-contains` on an object field looking for a matching
  // `uid` sub-field, so this flat array exists purely so
  // getUserJoinedSessions() can query "every session this uid is on" in a
  // single query, no matter whether they joined via Check Availability
  // (joinTour) or by scanning the guide's QR (addTouristToSession).
  touristUids?: string[];
  cancelledUids?: string[];
  checkedInUids?: string[];
  completedStops?: string[]; // ← stop IDs the guide has marked as visited (shared live with tourists)
  visitedStops?: VisitedStop[]; // Visit records with the tourists in the session at check-in time
  createdAt: string;
  status: 'pending' | 'active' | 'ended' | 'Cancelled';
  cancelReason?: string;
  cancelledAt?: string;
}

// ── Firestore refs ──────────────────────────────────────────────────────────

const sessionsCol = () => collection(firestore, 'sessions');
const sessionDoc = (sessionId: string) => doc(firestore, 'sessions', sessionId);
const counterDoc = (year: number) => doc(firestore, 'counters', `tourSessions_${year}`);

async function enrichGuideProfile(session: TourSession): Promise<TourSession> {
  if (!session.guideId) return session;

  try {
    const guideSnap = await getDoc(doc(firestore, 'tourGuides', session.guideId));
    if (guideSnap.exists()) {
      const guideProfile = guideSnap.data() as TourGuideProfile;
      session.guideProfile = guideProfile;
      session.guidePhotoUrl = guideProfile.photoUrl || guideProfile.img || session.guidePhotoUrl;
      session.guideName = session.guideName || `${guideProfile.firstName || ''} ${guideProfile.lastName || ''}`.trim();
    }
  } catch (error) {
    if (!isPermissionDeniedError(error)) console.warn('[sessionService] guide profile load failed:', error);
  }

  return session;
}

// ── Sequential, human-readable ID generation ─────────────────────────────────

/**
 * generateSequentialTourId
 * Atomically increments a per-year counter and returns a formatted ID:
 *
 *     TOUR-2026-0000-0001
 *
 * Uses a Firestore transaction so concurrent QR generations (two guides,
 * or rapid "Refresh QR" taps) can never produce the same number.
 */
export async function generateSequentialTourId(): Promise<string> {
  const year = new Date().getFullYear();
  const ref = counterDoc(year);

  const nextNumber = await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(ref);
    const current = snap.exists() ? (snap.data().count as number) || 0 : 0;
    const next = current + 1;
    transaction.set(ref, { count: next }, { merge: true });
    return next;
  });

  const padded = String(nextNumber).padStart(8, '0');
  const firstGroup = padded.slice(0, 4);
  const secondGroup = padded.slice(4);

  return `TOUR-${year}-${firstGroup}-${secondGroup}`;
}

// ── Slot key generation ─────────────────────────────────────────────────────

export function buildSessionSlotKey(guideId: string, date: string, startTime: string): string {
  return `${guideId}::${date}::${startTime}`.trim().toLowerCase();
}

export function resolveSessionForGuideSlot(
  guideId: string,
  slot: {
    date?: string;
    startTime?: string;
    sessionId?: string;
    slotKey?: string;
  },
  sessions: Array<{
    id: string;
    guideId?: string;
    slotKey?: string;
    rawStatus?: string;
  }>,
): { id: string; guideId?: string; slotKey?: string; rawStatus?: string } | null {
  if (slot.sessionId) {
    const directMatch = sessions.find((session) => session.id === slot.sessionId && session.guideId === guideId);
    if (directMatch) return directMatch;
  }

  const expectedSlotKey = slot.date && slot.startTime
    ? buildSessionSlotKey(guideId, slot.date, slot.startTime)
    : slot.slotKey?.trim().toLowerCase() || '';

  if (!expectedSlotKey) return null;

  const exactMatch = sessions.find((session) => {
    if (session.guideId !== guideId) return false;
    if (session.rawStatus === 'Cancelled') return false;
    return (session.slotKey || '').trim().toLowerCase() === expectedSlotKey;
  });

  return exactMatch || null;
}

// ── Write operations ─────────────────────────────────────────────────────────

/**
 * createSession
 * Creates a new session document using a sequential TOUR-YYYY-####-#### ID.
 * Returns the session ID.
 */
export async function createSession(params: {
  destinationId: string;
  destinationName: string;
  tourTypeId?: string;
  tourTypeName?: string;
  guideId: string;
  guideName: string;
  startTime: string;
  endTime?: string;
}): Promise<string> {
  const { destinationId, destinationName, tourTypeId, tourTypeName, guideId, guideName, startTime, endTime } = params;

  const id = await generateSequentialTourId();

  const sessionData = {
    destinationId,
    destinationName,
    tourTypeId: tourTypeId || '',
    tourTypeName: tourTypeName || '',
    guideId,
    guideName,
    startTime,
    endTime: endTime || '',
    tourists: [],
    touristUids: [],
    checkedInUids: [],
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  await setDoc(sessionDoc(id), sessionData);
  return id;
}

/**
 * getOrCreateSessionForSlot
 * Looks up (or creates) the session tied to a specific Admin-assigned
 * availability slot — using the slot's REAL date + startTime/endTime
 * instead of just a bare date (which was defaulting to midnight before).
 *
 * ATOMIC FIX: Uses a sessionSlotLocks/{slotKey} document + Firestore transaction
 * to prevent race conditions where two concurrent QR generations (same guide, same slot)
 * could create two separate session documents. The slot key is deterministic
 * (guideId::date::startTime), so only ONE session ever exists per slot.
 *
 * This is what GenerateQR.tsx calls instead of createSession().
 */
export async function getOrCreateSessionForSlot(params: {
  destinationId: string;
  destinationName: string;
  tourTypeId?: string;
  tourTypeName?: string;
  guideId: string;
  guideName: string;
  date: string;       // "YYYY-MM-DD"
  startTime: string;  // "HH:mm"
  endTime: string;    // "HH:mm"
  initialTourist?: Tourist;
}): Promise<TourSession> {
  const { destinationId, destinationName, tourTypeId, tourTypeName, guideId, guideName, date, startTime, endTime, initialTourist } = params;

  // Combine the Admin-assigned date + time-of-day into a real ISO instant —
  // this is the fix for the "midnight bug" (previously only `date` was used).
  const startDate = new Date(`${date}T${startTime}:00`);
  const endDate = new Date(`${date}T${endTime}:00`);
  if (endDate <= startDate) endDate.setDate(endDate.getDate() + 1);
  const startISO = startDate.toISOString();
  const endISO = endDate.toISOString();
  const slotKey = buildSessionSlotKey(guideId, date, startTime);
  const generatedSessionId = await generateSequentialTourId();

  const slotLockRef = doc(firestore, 'sessionSlotLocks', slotKey);

  const existingSession = await runTransaction(firestore, async (transaction) => {
    const lockSnap = await transaction.get(slotLockRef);
    if (lockSnap.exists()) {
      const lockedSessionId = String((lockSnap.data() as any)?.sessionId || '');
      if (lockedSessionId) {
        const existingRef = doc(firestore, 'sessions', lockedSessionId);
        const existingSnap = await transaction.get(existingRef);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as TourSession;
          const existingTourists = Array.isArray(existingData.tourists) ? existingData.tourists : [];
          const existingUids = Array.isArray(existingData.touristUids) ? existingData.touristUids : [];
          const hasActiveTourist = !!initialTourist?.uid && existingTourists.some(
            (tourist) => tourist.uid === initialTourist.uid && tourist.status !== 'Cancelled'
          );

          if (initialTourist?.uid && !hasActiveTourist) {
            const remainingTourists = existingTourists.filter((tourist) => tourist.uid !== initialTourist.uid);
            const remainingUids = existingUids.filter((uid) => uid !== initialTourist.uid);
            const tourist = { ...initialTourist, status: 'Joined' as const };
            transaction.update(existingRef, {
              tourists: [...remainingTourists, tourist],
              touristUids: [...remainingUids, initialTourist.uid],
              cancelledUids: (existingData.cancelledUids || []).filter((uid) => uid !== initialTourist.uid),
            });
            return {
              ...existingData,
              id: existingSnap.id,
              tourists: [...remainingTourists, tourist],
              touristUids: [...remainingUids, initialTourist.uid],
            } as TourSession;
          }

          return { ...existingData, id: existingSnap.id } as TourSession;
        }
      }
    }

    const ref = sessionDoc(generatedSessionId);
    const sessionData = {
      destinationId,
      destinationName,
      tourTypeId: tourTypeId || '',
      tourTypeName: tourTypeName || '',
      guideId,
      guideName,
      slotKey,
      startTime: startISO,
      endTime: endISO,
      tourists: initialTourist ? [{ ...initialTourist, status: 'Joined' as const }] : [],
      touristUids: initialTourist ? [initialTourist.uid] : [],
      checkedInUids: [],
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    transaction.set(ref, sessionData);
    transaction.set(slotLockRef, { sessionId: generatedSessionId, guideId, date, startTime, createdAt: serverTimestamp() }, { merge: true });
    return { id: generatedSessionId, ...sessionData } as TourSession;
  });

  if (initialTourist && initialTourist.uid) {
    const hasActiveInitialTourist = Array.isArray(existingSession.tourists)
      ? existingSession.tourists.some((tourist) => tourist.uid === initialTourist.uid && tourist.status !== 'Cancelled')
      : Array.isArray(existingSession.touristUids) && existingSession.touristUids.includes(initialTourist.uid);

    if (hasActiveInitialTourist) {
      void upsertBookingRecord(existingSession);
      return existingSession;
    }
  }

  void upsertBookingRecord(existingSession);
  return existingSession;
}

export async function getOrCreateSessionForSessionSetSlot(params: {
  setId: string;
  slotId: string;
  initialTourist?: Tourist;
}): Promise<TourSession> {
  const setRef = doc(firestore, 'tourSessionSets', params.setId);
  const slotRef = doc(firestore, 'tourSessionSets', params.setId, 'slots', params.slotId);
  const sessionRef = doc(firestore, 'sessions', `set-${params.setId}-${params.slotId}`);

  return runTransaction(firestore, async (transaction) => {
    const [setSnap, slotSnap, sessionSnap] = await Promise.all([
      transaction.get(setRef),
      transaction.get(slotRef),
      transaction.get(sessionRef),
    ]);
    if (!setSnap.exists() || !slotSnap.exists()) throw new Error('Tour session set or slot not found');

    const set = setSnap.data() as any;
    const slot = slotSnap.data() as any;
    const existing = sessionSnap.exists() ? sessionSnap.data() as TourSession : null;
    const tourists = Array.isArray(existing?.tourists) ? existing.tourists : [];
    const touristUids = Array.isArray(existing?.touristUids) ? existing.touristUids : [];
    let nextTourists = tourists;
    let nextUids = touristUids;

    if (params.initialTourist?.uid && !tourists.some((tourist) =>
      tourist.uid === params.initialTourist?.uid && tourist.status !== 'Cancelled'
    )) {
      nextTourists = [
        ...tourists.filter((tourist) => tourist.uid !== params.initialTourist?.uid),
        { ...params.initialTourist, status: 'Joined' as const },
      ];
      nextUids = [...new Set([...touristUids, params.initialTourist.uid])];
    }

    const start = new Date(`${slot.date}T${slot.startTime}:00`);
    const end = new Date(`${slot.date}T${slot.endTime}:00`);
    if (end <= start) end.setDate(end.getDate() + 1);
    const session = {
      id: sessionRef.id,
      setId: params.setId,
      slotId: params.slotId,
      guideId: String(set.guideId || ''),
      guideName: String(set.guideName || 'Tour Guide'),
      destinationId: String(set.destinationIds?.[0] || ''),
      destinationName: String(set.destinationNames?.[0] || 'Unknown'),
      tourTypeId: String(set.tourTypeId || ''),
      tourTypeName: String(set.tourTypeName || 'Tour'),
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      tourists: nextTourists,
      touristUids: nextUids,
      checkedInUids: existing?.checkedInUids || [],
      status: existing?.status || 'pending',
      createdAt: existing?.createdAt || new Date().toISOString(),
    } as TourSession;

    if (sessionSnap.exists()) transaction.update(sessionRef, {
      tourists: nextTourists,
      touristUids: nextUids,
    });
    else transaction.set(sessionRef, session);
    return session;
  });
}

/**
 * updateSlotWithSessionId
 * Links a session back to the guide's availabilitySlot by storing the sessionId.
 * This ensures admin can find the session when viewing the Tour Available Slots table.
 */
export async function updateSlotWithSessionId(
  guideId: string,
  date: string,
  startTime: string,
  sessionId: string
): Promise<void> {
  try {
    const guideRef = doc(firestore, 'tourGuides', guideId);
    await runTransaction(firestore, async (transaction) => {
      const guideSnap = await transaction.get(guideRef);
      if (!guideSnap.exists()) throw new Error('Guide not found');

      const slots = Array.isArray(guideSnap.data()['availabilitySlots'])
        ? [...guideSnap.data()['availabilitySlots']]
        : [];

      const slotIndex = slots.findIndex(
        (s: any) => s.date === date && s.startTime === startTime
      );

      if (slotIndex === -1) {
        console.warn(`[updateSlotWithSessionId] Slot not found: ${date} ${startTime}`);
        return;
      }

      slots[slotIndex].sessionId = sessionId;
      transaction.update(guideRef, { availabilitySlots: slots });
      console.log(`[updateSlotWithSessionId] Linked session ${sessionId} to slot ${date} ${startTime}`);
    });
  } catch (err) {
    console.error('[updateSlotWithSessionId] failed:', err);
  }
}

// ── Admin sync: Tour Guide Scheduling ────────────────────────────────────────
// tour-guide-management.page.html (Admin → "Tour Guide Scheduling") reads a
// `bookings` collection and binds: booking.id, booking.guideName,
// booking.tourDate, booking.tourists (count), booking.status
// ('On-going' | 'Completed' | 'Cancelled'). The "Session ID" column shows
// booking.id — which is now the same TOUR-YYYY-####-#### code shown on the
// guide's Generate QR screen, since bookings/{sessionId} always mirrors
// sessions/{sessionId} 1:1.

function mapSessionStatusToBookingStatus(
  status: TourSession['status']
): 'On-going' | 'Completed' | 'Cancelled' {
  if (status === 'ended') return 'Completed';
  if (status === 'Cancelled') return 'Cancelled';
  return 'On-going'; // both 'pending' and 'active' show as On-going on the admin table
}

/**
 * upsertBookingRecord
 * Mirrors a session into bookings/{sessionId} so the guide's generated QR
 * (tour type + date + time) immediately shows up on the Admin's
 * "Tour Guide Scheduling" page. Doc ID == session ID, so this is always a
 * safe overwrite — never creates duplicate booking rows for the same tour.
 */
export async function upsertBookingRecord(session: TourSession): Promise<void> {
  try {
    const tourDate = session.startTime
      ? new Date(session.startTime).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : '';

    await setDoc(
      doc(firestore, 'bookings', session.id),
      {
        id: session.id,
        guideId: session.guideId,
        guideName: session.guideName,
        destinationId: session.destinationId,
        destinationName: session.destinationName,
        tourTypeId: session.tourTypeId || '',
        tourTypeName: session.tourTypeName || '',
        tourDate,
        startTime: session.startTime,
        endTime: session.endTime || '',
        tourists: (session.tourists || []).filter((tourist) => tourist.status !== 'Cancelled').length,
        status: mapSessionStatusToBookingStatus(session.status),
        cancelReason: session.cancelReason || '',
        cancelledAt: session.cancelledAt || '',
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.error('[sessionService] upsertBookingRecord failed:', err);
  }
}

/**
 * addTouristToSession
 * Adds a tourist to the session's tourists array (if not already present).
 * Returns the updated tourist list.
 */
function getAgeFromBirthDate(dateString: string): number | '' {
  if (!dateString) return '';

  const birth = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return '';

  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const hasBirthdayPassed =
    today.getMonth() > birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate());

  if (!hasBirthdayPassed) age -= 1;
  return age > 0 ? age : 0;
}

export function hydrateTouristProfile(
  tourist: Partial<Tourist>,
  profile: Partial<any> | null | undefined
): Tourist {
  const birthDate = tourist.dateOfBirth || profile?.dateOfBirth || '';
  const monthName = birthDate
    ? new Date(`${birthDate}T00:00:00`).toLocaleString('en-US', { month: 'long' })
    : '';

  const computedAge = tourist.age ?? profile?.age ?? getAgeFromBirthDate(birthDate);

  // Handle name from different profile structures
  const profileName = typeof profile?.name === 'string'
    ? profile.name
    : profile?.name?.firstname
      ? `${profile.name.firstname} ${profile.name.surname || ''}`.trim()
      : profile?.displayName || '';

  return {
    uid: tourist.uid || '',
    name: tourist.name || profileName,
    email: tourist.email || profile?.email || '',
    joinedAt: tourist.joinedAt || new Date().toISOString(),
    status: tourist.status,
    cancelledAt: tourist.cancelledAt,
    cancelReason: tourist.cancelReason,
    gender: tourist.gender || profile?.gender || '',
    nationality: tourist.nationality || profile?.nationality || '',
    religion: tourist.religion || profile?.religion || '',
    dateOfBirth: birthDate,
    address: tourist.address || profile?.address || '',
    age: computedAge,
    birthMonth: tourist.birthMonth || monthName,
  };
}

export async function addTouristToSession(
  sessionId: string,
  tourist: Tourist
): Promise<Tourist[]> {
  const ref = sessionDoc(sessionId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Session not found');

  const data = snap.data() as TourSession;
  const currentTourists = data.tourists || [];
  const profile = tourist.uid ? await getSessionProfile(tourist.uid) : null;
  const hydratedTourist = hydrateTouristProfile(tourist, profile);
  hydratedTourist.status = 'Joined';

  // Guard against accidental duplicate writes from quick repeated taps or a
  // session-create + join-sync path that writes the same tourist twice.
  const existingTourist = [...currentTourists].reverse().find((t) => t.uid === hydratedTourist.uid);
  const hasActiveTourist = !!existingTourist && existingTourist.status !== 'Cancelled';
  if (hasActiveTourist) {
    const staleCancelledUids = (data.cancelledUids || []).filter((uid) => uid !== hydratedTourist.uid);
    if (staleCancelledUids.length !== (data.cancelledUids || []).length) {
      await updateDoc(ref, {
        cancelledUids: staleCancelledUids,
      });
    }

    // Tourist already joined with active status — just return enriched list
    const uids = currentTourists.map((t) => t.uid).filter(Boolean) as string[];
    const profileMap = await batchGetSessionProfiles(uids);
    return currentTourists.map((t) => {
      const profile = t.uid ? profileMap.get(t.uid) ?? null : null;
      return hydrateTouristProfile(t, profile);
    });
  }

  // Use a transaction to prevent duplicates — arrayUnion compares by serialized
  // JSON, so two entries with the same uid but different field values would both
  // be added. Instead, we read the current array, check for uid, and write back.
  try {
    await runTransaction(firestore, async (transaction) => {
      const freshSnap = await transaction.get(ref);
      if (!freshSnap.exists()) throw new Error('Session not found');
      const freshData = freshSnap.data() as TourSession;
      const freshTourists: Tourist[] = freshData.tourists || [];
      const freshUids: string[] = freshData.touristUids || [];

      // Check if tourist already exists (active)
      const alreadyExists = freshTourists.some((t) => t.uid === hydratedTourist.uid && t.status !== 'Cancelled');
      if (alreadyExists) return; // Another write beat us — safe to skip

      // Remove cancelled entry if re-joining
      const filteredTourists = freshTourists.filter((t) => t.uid !== hydratedTourist.uid);
      const filteredUids = freshUids.filter((uid) => uid !== hydratedTourist.uid);

      transaction.update(ref, {
        tourists: [...filteredTourists, hydratedTourist],
        touristUids: [...filteredUids, hydratedTourist.uid],
        cancelledUids: (freshData.cancelledUids || []).filter((uid) => uid !== hydratedTourist.uid),
      });
    });
  } catch (err: any) {
    // Surface permission errors loudly instead of failing silently — if your
    // Firestore rules only allow the guide (owner) to write to sessions/{id},
    // a tourist's join will fail here with 'permission-denied' and the
    // tourists array will never grow even though the session loads fine.
    console.error('[sessionService] addTouristToSession failed:', err?.code || err);
    throw err;
  }

  // Re-read to get the final state. If the document is temporarily unavailable,
  // fall back to the in-memory list so the rejoin flow remains resilient.
  const finalSnap = await getDoc(ref);
  const finalData = finalSnap.exists() ? (finalSnap.data() as TourSession) : null;
  const updatedTourists = finalData?.tourists || currentTourists;
  // Keep the admin booking row's tourist count current.
  void upsertBookingRecord({ ...data, id: sessionId, tourists: updatedTourists });

  return updatedTourists;
}

export async function checkInTouristToSession(
  sessionId: string,
  userId: string,
): Promise<void> {
  if (!userId) throw new Error('User not logged in');

  await runTransaction(firestore, async (transaction) => {
    const ref = sessionDoc(sessionId);
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Session not found');

    const session = snap.data() as TourSession;
    if (session.status === 'ended' || session.status === 'Cancelled') {
      throw new Error('This tour session is no longer active.');
    }

    let sessionTourists = [...(session.tourists || [])];
    let currentTourist = [...sessionTourists].reverse().find(
      (tourist) => tourist.uid === userId
    );
    let isActiveRegistration = !!currentTourist && currentTourist.status !== 'Cancelled';

    if (!Array.isArray(session.touristUids) || !session.touristUids.includes(userId)
      || !isActiveRegistration) {
      throw new Error('You are not registered for this tour session.');
    }

    // Fallback: if tourist is in touristUids but not in tourists array (e.g., addTouristToSession
    // failed silently due to Firestore rules), auto-add them here so QR scan works.
    if (!currentTourist || !isActiveRegistration) {
      const profile = await getSessionProfile(userId);
      const hydratedTourist = hydrateTouristProfile(
        { uid: userId, name: '', email: '', joinedAt: new Date().toISOString() },
        profile
      );
      hydratedTourist.status = 'Joined';
      sessionTourists.push(hydratedTourist);
      currentTourist = hydratedTourist;
      isActiveRegistration = true;
      // Write the updated tourists back
      transaction.update(ref, {
        tourists: sessionTourists,
      });
    }

    if (!isActiveRegistration) {
      throw new Error('You are not registered for this tour session.');
    }

    const checkedInUids = Array.isArray(session.checkedInUids) ? session.checkedInUids : [];
    if (!checkedInUids.includes(userId)) {
      transaction.update(ref, {
        checkedInUids: [...checkedInUids, userId],
        tourists: sessionTourists.map((tourist) => tourist.uid === userId && tourist.status !== 'Cancelled'
          ? { ...tourist, status: 'Checked-In' as const }
          : tourist),
      });
    }
  });
}

/**
 * updateSessionStatus
 * Updates the session status to 'active' or 'ended'.
 */
export async function updateSessionStatus(
  sessionId: string,
  status: 'active' | 'ended' | 'Cancelled',
  reason?: string
): Promise<void> {
  const current = await getSession(sessionId);
  if (!current) throw new Error('Session not found');

  const validTransition = status === 'active'
    ? current.status === 'pending' || current.status === 'active'
    : status === 'ended'
      ? current.status === 'active' || current.status === 'ended'
      : current.status === 'pending' || current.status === 'Cancelled';
  if (!validTransition) {
    throw new Error(`Cannot change session status from ${current.status} to ${status}.`);
  }

  const update: any = { status };

  if (status === 'active') {
    const nowIso = new Date().toISOString();
    const hasRealStart = !!current?.startTime && !Number.isNaN(new Date(current.startTime).getTime());
    if (!hasRealStart || (current?.status !== 'active' && current?.status !== 'ended')) {
      update.startTime = nowIso;
    }
  }

  if (status === 'ended' || status === 'Cancelled') {
    update.endTime = new Date().toISOString();
  }

  if (status === 'Cancelled') {
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    update.cancelReason = trimmedReason || 'No reason provided';
    update.cancelledAt = new Date().toISOString();
  }

  await updateDoc(sessionDoc(sessionId), update);

  const updated = await getSession(sessionId);
  if (updated) {
    void upsertBookingRecord(updated);

    const activityType = status === 'active' ? 'started' : status === 'ended' ? 'completed' : 'cancelled';
    const activityTitle = status === 'active' ? `Tour Started: ${updated.destinationName}` : status === 'ended' ? `Tour Ended: ${updated.destinationName}` : `Tour Cancelled: ${updated.destinationName}`;

    try {
      await addDoc(collection(firestore, 'activityLog'), {
        type: activityType,
        title: activityTitle,
        sessionId: updated.id,
        timestamp: serverTimestamp(),
        extra: {
          destinationName: updated.destinationName,
          guideName: updated.guideName,
          status: updated.status,
        },
      });
    } catch (err) {
      console.warn('[sessionService] Failed to write activity log:', err);
    }

    if (status === 'Cancelled') {
      return;
    }

    const title = status === 'active' ? 'Tour Started' : 'Tour Ended';
    const message = status === 'active'
      ? `The tour "${updated.destinationName}" has started!`
      : `The tour "${updated.destinationName}" has ended.`;

    const notificationUserIds = updated.tourists
      .map((tourist) => tourist.uid)
      .filter((uid): uid is string => !!uid);

    await Promise.all(notificationUserIds.map((userId) => createNotification({
      userId,
      type: 'reserved',
      title,
      message,
    })));
  }
}

async function getStopName(stopId: string): Promise<string> {
  try {
    const snap = await getDoc(doc(firestore, 'destinations', stopId));
    if (!snap.exists()) return '';
    const data = snap.data() as any;
    return data.title || data.name || '';
  } catch {
    return '';
  }
}

export async function cancelSession(sessionId: string, reason?: string): Promise<void> {
  await updateSessionStatus(sessionId, 'Cancelled', reason);
}

export async function cancelJoinedSession(
  sessionId: string,
  userId: string,
  reason: string,
): Promise<void> {
  const trimmedReason = reason.trim();
  if (!trimmedReason) throw new Error('Please provide a valid reason for cancelling this tour.');

  // Guide-slot fallback IDs ("slot:guideId:date:startTime") don't correspond to
  // a real Firestore session document — only update the guide's availabilitySlots.
  if (sessionId.startsWith('slot:')) {
    const parts = sessionId.split(':');
    const guideId = parts[1];
    if (!guideId) throw new Error('Invalid session reference.');

    const guideRef = doc(firestore, 'tourGuides', guideId);
    const guideSnap = await getDoc(guideRef);
    if (!guideSnap.exists()) throw new Error('Tour guide not found');

    const slots = Array.isArray(guideSnap.data().availabilitySlots)
      ? [...guideSnap.data().availabilitySlots]
      : [];
    // Find the slot by matching guideId + date + startTime from the fallback ID.
    const slotDate = parts[2] || '';
    const slotStartTime = parts[3] || '';
    const slotIndex = slots.findIndex((slot: any) =>
      slot.date === slotDate && slot.startTime === slotStartTime
    );
    if (slotIndex < 0) throw new Error('The assigned tour slot could not be found.');

    const slot = { ...slots[slotIndex] };
    const previousBookedCount = Number(slot.bookedCount ?? slot.sessionCount ?? 0);
    const previousSessionCount = Number(slot.sessionCount ?? previousBookedCount);
    const hadSlotRegistration = (Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [])
      .includes(userId);
    slot.joinedUserIds = (Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [])
      .filter((id: string) => id !== userId);
    slot.bookedCount = Math.max(0, previousBookedCount - (hadSlotRegistration ? 1 : 0));
    slot.sessionCount = Math.max(0, previousSessionCount - (hadSlotRegistration ? 1 : 0));
    slots[slotIndex] = slot;

    await updateDoc(guideRef, { availabilitySlots: slots });
    return;
  }

  await runTransaction(firestore, async (transaction) => {
    const sessionRef = sessionDoc(sessionId);
    const sessionSnap = await transaction.get(sessionRef);
    if (!sessionSnap.exists()) throw new Error('Session not found');

    const session = sessionSnap.data() as TourSession;
    if (session.status !== 'pending') {
      throw new Error('This tour can only be cancelled before it starts.');
    }
    const tourists = Array.isArray(session.tourists) ? session.tourists : [];
    const tourist = [...tourists].reverse().find((item) => item.uid === userId && item.status !== 'Cancelled');
    if (!session.touristUids?.includes(userId) || !tourist) {
      throw new Error('You are not joined to this tour.');
    }
    if (session.checkedInUids?.includes(userId) || tourist.status === 'Checked-In') {
      throw new Error('This tour cannot be cancelled after check-in.');
    }

    if (session.setId && session.slotId) {
      const slotRef = doc(firestore, 'tourSessionSets', session.setId, 'slots', session.slotId);
      const slotSnap = await transaction.get(slotRef);
      if (!slotSnap.exists()) throw new Error('The assigned tour slot could not be found.');
      const slot = slotSnap.data() as any;
      const joinedUserIds = Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [];
      const hadSlotRegistration = joinedUserIds.includes(userId);
      transaction.update(slotRef, {
        joinedUserIds: joinedUserIds.filter((id: string) => id !== userId),
        bookedCount: Math.max(0, Number(slot.bookedCount || 0) - (hadSlotRegistration ? 1 : 0)),
        status: 'open',
      });
      transaction.update(sessionRef, {
        tourists: tourists.map((item) => (item.uid === userId && item.status !== 'Cancelled' && item.joinedAt === tourist.joinedAt)
          ? { ...item, status: 'Cancelled', cancelReason: trimmedReason, cancelledAt: new Date().toISOString() }
          : item),
        touristUids: session.touristUids || [],
        cancelledUids: [...new Set([...(session.cancelledUids || []), userId])],
        checkedInUids: (session.checkedInUids || []).filter((id) => id !== userId),
      });
      return;
    }

    const guideRef = doc(firestore, 'tourGuides', session.guideId);
    const guideSnap = await transaction.get(guideRef);
    if (!guideSnap.exists()) throw new Error('Tour guide not found');

    const slots = Array.isArray(guideSnap.data().availabilitySlots)
      ? [...guideSnap.data().availabilitySlots]
      : [];
    const sessionStart = new Date(session.startTime).getTime();
    const slotIndex = slots.findIndex((slot: any) =>
      new Date(`${slot.date}T${slot.startTime}:00`).getTime() === sessionStart
    );
    if (slotIndex < 0) throw new Error('The assigned tour slot could not be found.');

    const slot = { ...slots[slotIndex] };
    const previousBookedCount = Number(slot.bookedCount ?? slot.sessionCount ?? 0);
    const previousSessionCount = Number(slot.sessionCount ?? previousBookedCount);
    const hadSlotRegistration = (Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [])
      .includes(userId);
    slot.joinedUserIds = (Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [])
      .filter((id: string) => id !== userId);
    slot.bookedCount = Math.max(0, previousBookedCount - (hadSlotRegistration ? 1 : 0));
    slot.sessionCount = Math.max(0, previousSessionCount - (hadSlotRegistration ? 1 : 0));
    slots[slotIndex] = slot;

    transaction.update(guideRef, { availabilitySlots: slots });
    transaction.update(sessionRef, {
      tourists: tourists.map((item) => (item.uid === userId && item.status !== 'Cancelled' && (!tourist || item.joinedAt === tourist.joinedAt))
        ? {
            ...item,
            status: 'Cancelled',
            cancelReason: trimmedReason,
            cancelledAt: new Date().toISOString(),
          }
        : item),
      touristUids: session.touristUids || [],
      cancelledUids: [...new Set([...(session.cancelledUids || []), userId])],
      checkedInUids: (session.checkedInUids || []).filter((id) => id !== userId),
    });
  });

  const updated = await getSession(sessionId);
  if (updated) void upsertBookingRecord(updated);
}

/**
 * markStopVisited
 * Guide-only action: flags a tour stop (by destination ID) as visited/done.
 * Written atomically with arrayUnion so it's safe even if called in quick
 * succession, and it's picked up live by tourists via subscribeSession —
 * this is what powers the "tapos na sila sa destination" indicator on the
 * tourist's TourSession view.
 */
export async function markStopVisited(sessionId: string, stopId: string): Promise<void> {
  const session = await runTransaction(firestore, async (transaction): Promise<TourSession | null> => {
    const ref = sessionDoc(sessionId);
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Session not found');

    const current = { id: snap.id, ...snap.data() } as TourSession;
    if (current.status !== 'active') throw new Error('The tour session is not active.');
    if ((current.completedStops || []).includes(stopId)) return null;

    transaction.update(ref, { completedStops: arrayUnion(stopId) });
    return current;
  });

  // Another guide tab may have claimed this stop while this transaction was
  // retrying. Only the transaction winner may create visit analytics.
  if (!session) return;

  const stopName = await getStopName(stopId);
  const checkedInUids = Array.isArray(session.checkedInUids) ? session.checkedInUids : [];
  const checkedInTourists = checkedInUids.length > 0
    ? (session.tourists || []).filter((tourist): tourist is Tourist => !!tourist.uid && checkedInUids.includes(tourist.uid))
    : [];
  const visitedStop: VisitedStop = {
    destinationId: stopId,
    destinationName: stopName || 'Tour stop',
    visitedAt: new Date().toISOString(),
    touristUids: checkedInTourists.map((tourist) => tourist.uid as string),
    tourists: checkedInTourists,
  };

  await updateDoc(sessionDoc(sessionId), { visitedStops: arrayUnion(visitedStop) });

    // One deterministic visit per scanned tourist and destination. This is
    // what feeds Admin -> Tours visits without double-counting re-renders or
    // repeated taps on the same stop.
  await Promise.all(visitedStop.tourists
    .filter((tourist) => !!tourist.uid)
    .map((tourist) => setDoc(
      doc(firestore, 'visits', `${sessionId}__${stopId}__${tourist.uid}`),
      {
        sessionId,
        userId: tourist.uid,
        visitorId: tourist.uid,
        destinationId: stopId,
        destinationTop: visitedStop.destinationName,
        scannedAt: visitedStop.visitedAt,
        visitSource: 'tour-session',
      },
      { merge: true }
    )));

  await addDoc(collection(firestore, 'activityLog'), {
    type: 'checkin',
    title: `Destination visited: ${visitedStop.destinationName}`,
    sessionId,
    timestamp: serverTimestamp(),
    extra: {
      destinationId: stopId,
      destinationName: visitedStop.destinationName,
      guideName: session.guideName,
      tourName: session.destinationName,
      touristUids: visitedStop.touristUids,
      touristCount: visitedStop.tourists.length,
    },
  });
}

/**
 * unmarkStopVisited
 * Reverts a stop back to "not yet visited" — lets the guide undo a mistaken tap.
 */
export async function unmarkStopVisited(sessionId: string, stopId: string): Promise<void> {
  const snap = await getDoc(sessionDoc(sessionId));
  if (!snap.exists()) return;
  const data = snap.data() as TourSession;
  const remaining = (data.completedStops || []).filter((id) => id !== stopId);
  const remainingVisitedStops = (data.visitedStops || []).filter(
    (stop) => stop.destinationId !== stopId
  );
  await updateDoc(sessionDoc(sessionId), {
    completedStops: remaining,
    visitedStops: remainingVisitedStops,
  });

  const tourists = data.tourists || [];
  await Promise.all(tourists
    .filter((tourist) => !!tourist.uid)
    .map((tourist) => deleteDoc(
      doc(firestore, 'visits', `${sessionId}__${stopId}__${tourist.uid}`)
    )));
}

// ── Read operations ──────────────────────────────────────────────────────────

/**
 * getSession
 * Fetches a single session document.
 */
export async function getSession(sessionId: string): Promise<TourSession | null> {
  try {
    let snap = await getDoc(sessionDoc(sessionId));
    let sessionData: Record<string, unknown> | null = snap.exists()
      ? snap.data() as Record<string, unknown>
      : null;

    // Older/generated tour records may survive only in the mirrored bookings
    // collection. Keep the tourist review flow usable for those sessions.
    if (!sessionData) {
      const bookingSnap = await getDoc(doc(firestore, 'bookings', sessionId));
      if (bookingSnap.exists()) sessionData = bookingSnap.data() as Record<string, unknown>;
    }

    if (!sessionData) return null;
    const session = { id: sessionId, ...sessionData } as TourSession;
    await enrichGuideProfile(session);
    if (Array.isArray(session.tourists) && session.tourists.length > 0) {
      const uids = session.tourists.map((t) => t.uid).filter(Boolean) as string[];
      const profileMap = await batchGetSessionProfiles(uids);
      session.tourists = session.tourists.map((tourist) => {
        const profile = tourist.uid ? profileMap.get(tourist.uid) ?? null : null;
        return hydrateTouristProfile(tourist, profile);
      });
    }
    return session;
  } catch (err) {
    console.error('[sessionService] getSession error:', err);
    return null;
  }
}

/**
 * getUserJoinedSessions
 * Every session this tourist is on, regardless of whether they joined via
 * "Check Availability" (tourScheduleService.joinTour) or by scanning the
 * guide's QR (addTouristToSession from TourSession.tsx) — both paths now
 * write into the same touristUids array, so this single query is the
 * correct source of truth for a tourist-facing "My Tours" / history screen.
 * Sorted newest-first by startTime (client-side, since startTime is a plain
 * ISO string rather than a Firestore Timestamp).
 *
 * NOTE: if you add an orderBy() to this query later, Firestore will need a
 * composite index on (touristUids array-contains, startTime) — leaving the
 * sort client-side avoids requiring that index to be created manually.
 */
function normalizeSlotIsoValue(date: string, timeValue: string | undefined, fallbackTime = '00:00'): string {
  const value = (timeValue || fallbackTime).trim();

  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}T/.test(value) || /Z$/i.test(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
  }

  if (!date) return '';
  const parsed = new Date(`${date}T${value}:00`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

function normalizeSessionForViewer(session: TourSession, uid: string): TourSession {
  const tourists = (session.tourists || []).filter((tourist) => !!tourist.uid);
  const viewerTourists = tourists.filter((tourist) => tourist.uid === uid);
  const viewerTourist = viewerTourists.find((tourist) => tourist.status !== 'Cancelled')
    || viewerTourists[viewerTourists.length - 1];
  const viewerCancelled = session.cancelledUids?.includes(uid)
    && viewerTourist?.status === 'Cancelled'
    && !viewerTourists.some((tourist) => tourist.status !== 'Cancelled');

  return {
    ...session,
    tourists,
    ...(viewerCancelled
      ? {
          status: 'Cancelled' as const,
          cancelReason: viewerTourist.cancelReason || session.cancelReason,
          cancelledAt: viewerTourist.cancelledAt || session.cancelledAt,
        }
      : {}),
  };
}

function getComparableSlotKey(guideId: string, date?: string, time?: string, iso?: string): string {
  const pad = (value: number) => String(value).padStart(2, '0');

  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return `${guideId}::${parsed.toISOString().slice(0, 16)}`;
    }
  }

  if (date && time) {
    const parsed = new Date(`${date}T${time}:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return `${guideId}::${parsed.toISOString().slice(0, 16)}`;
    }
  }

  return `${guideId}::${date || ''}T${time || ''}`;
}

function getLatestTouristEntry<T extends { joinedAt?: string; cancelledAt?: string; updatedAt?: string }>(entries: T[]): T | undefined {
  return entries.reduce<T | undefined>((latest, current) => {
    if (!latest) return current;

    const latestTime = latest.joinedAt || latest.cancelledAt || latest.updatedAt || '';
    const currentTime = current.joinedAt || current.cancelledAt || current.updatedAt || '';

    if (!latestTime && currentTime) return current;
    if (!currentTime) return latest;

    return new Date(currentTime).getTime() >= new Date(latestTime).getTime() ? current : latest;
  }, undefined);
}

export function expandUserRegistrations(session: TourSession, uid: string): TourSession[] {
  const registrations = (session.tourists || []).filter((tourist) => tourist.uid === uid);
  if (registrations.length === 0) {
    return [normalizeSessionForViewer(session, uid)];
  }

  // Primary source of truth: the latest entry in session.tourists[] for this user.
  // Legacy arrays like cancelledUids are kept only as metadata, not as override.
  const latestRegistration = getLatestTouristEntry(registrations) ?? registrations[0];
  const ordered = [latestRegistration, ...registrations.filter((tourist) => tourist !== latestRegistration)]
    .sort((a, b) => {
      const aTime = a.joinedAt || a.cancelledAt || a.updatedAt || '';
      const bTime = b.joinedAt || b.cancelledAt || b.updatedAt || '';
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    });

  return ordered.map((tourist, index) => ({
    ...session,
    id: `${session.id}__${tourist.uid}__${tourist.joinedAt || index}`,
    sourceSessionId: session.id,
    tourists: [tourist],
    touristUids: tourist.uid ? [tourist.uid] : [],
    status: tourist.status === 'Cancelled' ? 'Cancelled' : session.status,
    cancelReason: tourist.cancelReason || session.cancelReason,
    cancelledAt: tourist.cancelledAt || session.cancelledAt,
  }));
}

export function buildJoinedSessionFallbacks(
  uid: string,
  sessions: TourSession[],
  guideSlots: Array<{
    guideId: string;
    guideName: string;
    guidePhotoUrl?: string;
    destinationId: string;
    destinationName: string;
    tourTypeId?: string;
    tourTypeName?: string;
    startTime: string;
    endTime?: string;
    date: string;
    joinedUserIds?: string[];
    cancelledUserIds?: string[];
    cancelledUids?: string[];
    cancelReason?: string;
    cancelledAt?: string;
  }>
): TourSession[] {
  const sessionMap = new Map<string, TourSession>();

  // Build a set of (guideId, normalizedStartTime) pairs so guide-slot
  // fallbacks that overlap an existing session document are skipped.
  const coveredGuideSlots = new Set<string>();

  sessions.forEach((session) => {
    const hasUidInFlatList = Array.isArray(session.touristUids) && session.touristUids.includes(uid);
    const hasUidInTouristsList = Array.isArray(session.tourists) && session.tourists.some((tourist) => tourist.uid === uid);

    if (hasUidInFlatList || hasUidInTouristsList) {
      sessionMap.set(session.id, session);
      // Mark any real session as covering this guide+start instant so a stale
      // cancelled slot fallback does not reappear after a successful rejoin.
      if (session.guideId && session.startTime) {
        coveredGuideSlots.add(getComparableSlotKey(session.guideId, undefined, undefined, session.startTime));
      }
    }
  });

  guideSlots.forEach((slot) => {
    const joinedUserIds = Array.isArray(slot.joinedUserIds) ? slot.joinedUserIds : [];
    const cancelledUserIds = Array.from(new Set([
      ...(Array.isArray(slot.cancelledUserIds) ? slot.cancelledUserIds : []),
      ...(Array.isArray(slot.cancelledUids) ? slot.cancelledUids : []),
    ]));
    const isJoined = joinedUserIds.includes(uid);
    const isCancelled = !isJoined && cancelledUserIds.includes(uid);

    if (!isJoined && !isCancelled) return;

    const fallbackId = `slot:${slot.guideId}:${slot.date}:${slot.startTime}`;
    const existing = sessionMap.get(fallbackId);

    const slotNormalizedStart = getComparableSlotKey(slot.guideId, slot.date, slot.startTime);
    if (!existing && slotNormalizedStart && coveredGuideSlots.has(slotNormalizedStart)) {
      return;
    }

    const merged: TourSession = existing || {
      id: fallbackId,
      destinationId: slot.destinationId,
      destinationName: slot.destinationName,
      guideId: slot.guideId,
      guideName: slot.guideName,
      guidePhotoUrl: slot.guidePhotoUrl,
      startTime: slotNormalizedStart,
      endTime: normalizeSlotIsoValue(slot.date, slot.endTime),
      tourists: [],
      touristUids: [uid],
      createdAt: new Date().toISOString(),
      status: isCancelled ? 'Cancelled' : 'pending',
      cancelReason: isCancelled ? (slot.cancelReason || 'Cancelled by guide') : undefined,
      cancelledAt: isCancelled ? (slot.cancelledAt || new Date().toISOString()) : undefined,
      tourTypeId: slot.tourTypeId || '',
      tourTypeName: slot.tourTypeName || 'Tour',
    };

    if (!existing) {
      sessionMap.set(fallbackId, merged);
    }
  });

  return Array.from(sessionMap.values()).sort((a, b) => {
    const aTime = a.startTime ? new Date(a.startTime).getTime() : 0;
    const bTime = b.startTime ? new Date(b.startTime).getTime() : 0;
    return bTime - aTime;
  });
}

export async function getUserJoinedSessions(uid: string): Promise<TourSession[]> {
  try {
    // Keep the primary read isolated and scoped to the signed-in tourist.
    // Optional enrichment must not make the user's history disappear when
    // supporting reads are unavailable.
    let sessionsSnap: Awaited<ReturnType<typeof getDocs>> | null = null;
    try {
      sessionsSnap = await getDocs(
        query(sessionsCol(), where('touristUids', 'array-contains', uid))
      );
    } catch (error) {
      if (!isPermissionDeniedError(error)) throw error;
    }
    const [guidesResult, tourTypesResult] = await Promise.allSettled([
      getDocs(collection(firestore, 'tourGuides')),
      getDocs(collection(firestore, 'tourTypes')),
    ]);
    const guidesSnap = guidesResult.status === 'fulfilled' ? guidesResult.value : null;
    const tourTypesSnap = tourTypesResult.status === 'fulfilled' ? tourTypesResult.value : null;

    const tourTypeNames = new Map(
      (tourTypesSnap?.docs || []).map((tourTypeDoc) => [
        tourTypeDoc.id,
        String(tourTypeDoc.data().name || tourTypeDoc.data().title || ''),
      ])
    );

    const sessions: TourSession[] = [];
    (sessionsSnap?.docs || []).forEach((d) => {
      const session = { id: d.id, ...(d.data() as Record<string, unknown>) } as TourSession;
      session.tourTypeName = session.tourTypeName || tourTypeNames.get(session.tourTypeId || '') || 'Tour';
      sessions.push(...expandUserRegistrations(session, uid));
    });

    sessions.forEach((session) => {
      const guideData = guidesSnap?.docs.find((guideDoc) => guideDoc.id === session.guideId)?.data() as any;
      session.guidePhotoUrl = guideData?.photoUrl || guideData?.img || '';
    });

    const guideSlots = (guidesSnap?.docs || []).flatMap((guideDoc) => {
      const data = guideDoc.data() as any;
      const slots = Array.isArray(data.availabilitySlots) ? data.availabilitySlots : [];

      return slots
        .filter((slot: any) => {
          const joined = Array.isArray(slot.joinedUserIds) && slot.joinedUserIds.includes(uid);
          const cancelled = Array.isArray(slot.cancelledUids) && slot.cancelledUids.includes(uid)
            || Array.isArray(slot.cancelledUserIds) && slot.cancelledUserIds.includes(uid);
          return joined || cancelled;
        })
        .map((slot: any) => ({
          guideId: guideDoc.id,
          guideName: `${data.firstName || ''} ${data.lastName || ''}`.trim() || 'Unknown Guide',
          guidePhotoUrl: data.photoUrl || data.img || '',
          destinationId: data.assignedDestId || '',
          destinationName: data.assignedDestName || 'Unknown',
          tourTypeId: data.tourTypeIds?.[0] || '',
          tourTypeName: tourTypeNames.get(data.tourTypeIds?.[0] || '') || 'Tour',
          startTime: slot.startTime || '',
          endTime: slot.endTime || '',
          date: slot.date || '',
          joinedUserIds: slot.joinedUserIds || [],
          cancelledUserIds: slot.cancelledUserIds || [],
          cancelledUids: slot.cancelledUids || [],
          cancelReason: slot.cancelReason || '',
          cancelledAt: slot.cancelledAt || '',
        }));
    });

    const result = buildJoinedSessionFallbacks(uid, sessions, guideSlots);
    cacheJoinedSessions(uid, result);
    return result;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      console.error('[sessionService] getUserJoinedSessions failed:', err);
    }
    const cached = getCachedJoinedSessions(uid);
    return cached || [];
  }
}

/**
 * subscribeSession
 * Real-time listener for a session.
 * Returns an unsubscribe function.
 */
export function subscribeSession(
  sessionId: string,
  onChange: (session: TourSession | null) => void
): Unsubscribe {
  return onSnapshot(
    sessionDoc(sessionId),
    async (snap) => {
      if (!snap.exists()) { onChange(null); return; }
      const session = { id: snap.id, ...snap.data() } as TourSession;
      await enrichGuideProfile(session);
      if (Array.isArray(session.tourists) && session.tourists.length > 0) {
        const uids = session.tourists.map((t) => t.uid).filter(Boolean) as string[];
        const profileMap = await batchGetSessionProfiles(uids);
        session.tourists = session.tourists.map((tourist) => {
          const profile = tourist.uid ? profileMap.get(tourist.uid) ?? null : null;
          return hydrateTouristProfile(tourist, profile);
        });
      }
      onChange(session);
    },
    (err) => console.error('[sessionService] subscribeSession error:', err)
  );
}

/**
 * Live tourist history/session state. The session document is the shared
 * source of truth for guide starts, destination progress, cancellation, and
 * closure, so the tourist list must not depend on a one-time read.
 */
export function subscribeUserJoinedSessions(
  uid: string,
  onChange: (sessions: TourSession[]) => void,
): Unsubscribe {
  const sessionsQuery = query(sessionsCol(), where('touristUids', 'array-contains', uid));
  const tourTypeNamesPromise = getDocs(collection(firestore, 'tourTypes'))
    .then((snap) => new Map(snap.docs.map((tourTypeDoc) => [
      tourTypeDoc.id,
      String(tourTypeDoc.data().name || tourTypeDoc.data().title || ''),
    ])))
    .catch(() => new Map<string, string>());

  // Also subscribe to tourGuides to catch slot-based joins (upcoming tours)
  // that don't have a session document yet.
  const guidesQuery = collection(firestore, 'tourGuides');

  let sessionDocs: TourSession[] = [];
  let guideSlots: any[] = [];

  const emitCombined = async () => {
    const tourTypeNames = await tourTypeNamesPromise;
    // Enrich sessions with tour type names
    sessionDocs.forEach((session) => {
      session.tourTypeName = session.tourTypeName || tourTypeNames.get(session.tourTypeId || '') || 'Tour';
    });
    const result = buildJoinedSessionFallbacks(uid, sessionDocs, guideSlots);
    cacheJoinedSessions(uid, result);
    onChange(result);
  };

  const unsubSessions = onSnapshot(
    sessionsQuery,
    async (snap) => {
      sessionDocs = snap.docs
        .flatMap((item) => {
          const session = { id: item.id, ...item.data() } as TourSession;
          return expandUserRegistrations(session, uid);
        });
      await emitCombined();
    },
    (err) => {
      if (!isPermissionDeniedError(err)) {
        console.error('[sessionService] subscribeUserJoinedSessions sessions error:', err);
      }
      sessionDocs = [];
      void emitCombined();
      const cached = getCachedJoinedSessions(uid);
      if (cached) onChange(cached);
    },
  );

  const unsubGuides = onSnapshot(
    guidesQuery,
    async (snap) => {
      guideSlots = snap.docs.flatMap((guideDoc) => {
        const data = guideDoc.data() as any;
        const slots = Array.isArray(data.availabilitySlots) ? data.availabilitySlots : [];
        return slots
          .filter((slot: any) => {
            const joined = Array.isArray(slot.joinedUserIds) && slot.joinedUserIds.includes(uid);
            const cancelled = (Array.isArray(slot.cancelledUids) && slot.cancelledUids.includes(uid))
              || (Array.isArray(slot.cancelledUserIds) && slot.cancelledUserIds.includes(uid));
            return joined || cancelled;
          })
          .map((slot: any) => ({
            guideId: guideDoc.id,
            guideName: `${data.firstName || ''} ${data.lastName || ''}`.trim() || 'Unknown Guide',
            guidePhotoUrl: data.photoUrl || data.img || '',
            destinationId: data.assignedDestId || '',
            destinationName: data.assignedDestName || 'Unknown',
            tourTypeId: data.tourTypeIds?.[0] || '',
            tourTypeName: '', // Will be resolved in emitCombined
            startTime: slot.startTime || '',
            endTime: slot.endTime || '',
            date: slot.date || '',
            joinedUserIds: slot.joinedUserIds || [],
            cancelledUserIds: slot.cancelledUserIds || [],
            cancelledUids: slot.cancelledUids || [],
            cancelReason: slot.cancelReason || '',
            cancelledAt: slot.cancelledAt || '',
          }));
      });
      await emitCombined();
    },
    (err) => {
      console.error('[sessionService] subscribeUserJoinedSessions guides error:', err);
    },
  );

  return () => {
    unsubSessions();
    unsubGuides();
  };
}
