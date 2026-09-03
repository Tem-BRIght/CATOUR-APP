// src/services/favoritesService.ts
// ─────────────────────────────────────────────────────────────────────────────
// Manages per-user favorites stored in Firestore.
//
// Collection path:  favorites/{uid}/items/{destId}
//
// Exports consumed by the app:
//   home.tsx           → toggleFavorite, subscribeFavoriteIds
//   Favorites.tsx      → subscribeFavorites, removeFavorite, FavoriteEntry
//   DestinationDetail  → toggleFavorite, getFavoriteIds
// ─────────────────────────────────────────────────────────────────────────────

import {
  collection, doc,
  setDoc, deleteDoc, getDocs,
  query, orderBy, onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { firestore } from '../firebase';
import { Destination } from '../types';

// ── Offline cache (localStorage) ─────────────────────────────────────────────
// Stores favorites per user so the Favorites page and heart icons work offline.
const CACHE_KEY_IDS_PREFIX    = 'catour:cache:favorites:ids:';
const CACHE_KEY_ENTRIES_PREFIX = 'catour:cache:favorites:entries:';
const CACHE_MAX_AGE_MS        = 7 * 24 * 60 * 60 * 1000; // 7 days

interface CacheEnvelope<T> {
  data: T;
  cachedAt: number;
}

function writeCache<T>(key: string, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = { data, cachedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // localStorage full or unavailable — degrade silently
  }
}

function readCache<T>(key: string): CacheEnvelope<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as CacheEnvelope<T>;
    if (Date.now() - envelope.cachedAt > CACHE_MAX_AGE_MS) return null;
    return envelope;
  } catch {
    return null;
  }
}

function cacheFavoriteIds(uid: string, ids: Set<string>): void {
  writeCache(`${CACHE_KEY_IDS_PREFIX}${uid}`, Array.from(ids));
}

function getCachedFavoriteIds(uid: string): Set<string> | null {
  const envelope = readCache<string[]>(`${CACHE_KEY_IDS_PREFIX}${uid}`);
  return envelope ? new Set(envelope.data) : null;
}

function cacheFavoriteEntries(uid: string, entries: FavoriteEntry[]): void {
  writeCache(`${CACHE_KEY_ENTRIES_PREFIX}${uid}`, entries);
}

function getCachedFavoriteEntries(uid: string): FavoriteEntry[] | null {
  const envelope = readCache<FavoriteEntry[]>(`${CACHE_KEY_ENTRIES_PREFIX}${uid}`);
  return envelope?.data ?? null;
}

// ── FavoriteEntry — what we store per item ────────────────────────────────────

export interface FavoriteEntry {
  id:       string;
  name:     string;
  image:    string;
  address:  string;
  rating:   string;
  addedAt:  number;   // Unix ms timestamp — used for newest-first sort
}

// ── Firestore refs ────────────────────────────────────────────────────────────

const itemsCol = (uid: string) =>
  collection(firestore, 'favorites', uid, 'items');

const itemDoc = (uid: string, destId: string) =>
  doc(firestore, 'favorites', uid, 'items', destId);

// ── Write helpers ─────────────────────────────────────────────────────────────

export async function addFavorite(uid: string, dest: Destination): Promise<void> {
  const entry: FavoriteEntry = {
    id:      dest.id,
    name:    dest.title || dest.name || '',
    image:   dest.image || dest.imageUrl || '',
    address: dest.address || '',
    rating:  String(dest.rating ?? ''),
    addedAt: Date.now(),
  };
  await setDoc(itemDoc(uid, dest.id), entry);
}

export async function removeFavorite(uid: string, destId: string): Promise<void> {
  await deleteDoc(itemDoc(uid, destId));
}

/**
 * toggleFavorite
 * Adds or removes the favorite and returns the NEW isFavorite boolean.
 * Used by home.tsx and DestinationDetail.
 */
export async function toggleFavorite(
  uid:              string,
  dest:             Destination,
  currentlyFavorite: boolean,
): Promise<boolean> {
  if (currentlyFavorite) {
    await removeFavorite(uid, dest.id);
    return false;
  }
  await addFavorite(uid, dest);
  return true;
}

// ── One-time reads ────────────────────────────────────────────────────────────

/**
 * getFavoriteIds
 * Returns a Set of favorited destination IDs.
 * Used by DestinationDetail to know the initial heart state.
 */
export async function getFavoriteIds(uid: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(itemsCol(uid));
    const ids = new Set(snap.docs.map(d => d.id));
    cacheFavoriteIds(uid, ids);
    return ids;
  } catch (err) {
    console.error('[favoritesService] getFavoriteIds failed:', err);
    const cached = getCachedFavoriteIds(uid);
    return cached || new Set();
  }
}

/**
 * getFavorites
 * Returns full entries sorted newest-first.
 */
export async function getFavorites(uid: string): Promise<FavoriteEntry[]> {
  try {
    const snap = await getDocs(query(itemsCol(uid), orderBy('addedAt', 'desc')));
    const entries = snap.docs.map(d => d.data() as FavoriteEntry);
    cacheFavoriteEntries(uid, entries);
    return entries;
  } catch (err) {
    console.error('[favoritesService] getFavorites failed:', err);
    const cached = getCachedFavoriteEntries(uid);
    return cached || [];
  }
}

// ── Real-time listeners ───────────────────────────────────────────────────────

/**
 * subscribeFavoriteIds
 * Streams a Set<string> of favorited IDs — used by home.tsx for live heart state.
 * Returns an unsubscribe function — call in useEffect cleanup.
 */
export function subscribeFavoriteIds(
  uid:      string,
  onChange: (ids: Set<string>) => void,
): Unsubscribe {
  return onSnapshot(
    query(itemsCol(uid)),
    (snap) => {
      const ids = new Set(snap.docs.map(d => d.id));
      cacheFavoriteIds(uid, ids);
      onChange(ids);
    },
    (err) => {
      console.error('[favoritesService] subscribeFavoriteIds error:', err);
      // Offline — serve cached data
      const cached = getCachedFavoriteIds(uid);
      if (cached) onChange(cached);
    },
  );
}

/**
 * subscribeFavorites
 * Streams full FavoriteEntry[] sorted newest-first — used by Favorites.tsx.
 * Returns an unsubscribe function — call in useEffect cleanup.
 */
export function subscribeFavorites(
  uid:      string,
  onChange: (entries: FavoriteEntry[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(itemsCol(uid), orderBy('addedAt', 'desc')),
    (snap) => {
      const entries = snap.docs.map(d => d.data() as FavoriteEntry);
      cacheFavoriteEntries(uid, entries);
      onChange(entries);
    },
    (err) => {
      console.error('[favoritesService] subscribeFavorites error:', err);
      // Offline — serve cached data
      const cached = getCachedFavoriteEntries(uid);
      if (cached) onChange(cached);
    },
  );
}