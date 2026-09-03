import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ firestore: { type: 'fake-firestore' } }));
vi.mock('./destinationService', () => ({ fetchDestinations: vi.fn() }));
vi.mock('./groqClient', () => ({ callGroqChat: vi.fn() }));

import { isArrivalVelocityValid, findArrival, GeofenceDestination } from './proximityAIService';

describe('isArrivalVelocityValid', () => {
  it('returns true for null/undefined speed', () => {
    expect(isArrivalVelocityValid(null)).toBe(true);
    expect(isArrivalVelocityValid(undefined)).toBe(true);
  });

  it('returns true for NaN speed', () => {
    expect(isArrivalVelocityValid(NaN)).toBe(true);
  });

  it('returns true for negative speed (GPS glitch)', () => {
    expect(isArrivalVelocityValid(-5)).toBe(true);
  });

  it('returns true for walking speed (~5 km/h = 1.4 m/s)', () => {
    expect(isArrivalVelocityValid(1.4)).toBe(true);
  });

  it('returns true for jogging speed (~10 km/h = 2.8 m/s)', () => {
    expect(isArrivalVelocityValid(2.8)).toBe(true);
  });

  it('returns true just under the threshold (~60 km/h = 16.6 m/s)', () => {
    expect(isArrivalVelocityValid(16.6)).toBe(true);
  });

  it('returns false for highway speed (>17 m/s = >61 km/h)', () => {
    expect(isArrivalVelocityValid(20)).toBe(false);
    expect(isArrivalVelocityValid(50)).toBe(false);
  });
});

describe('findArrival', () => {
  const destinations: GeofenceDestination[] = [
    {
      id: 'd1',
      name: 'Pasig Cathedral',
      imageUrl: '',
      image: '',
      desc: '',
      address: '',
      rating: 0,
      location: { lat: 14.5764, lng: 121.0851 },
    } as any,
    {
      id: 'd2',
      name: 'Plaza Rizal',
      imageUrl: '',
      image: '',
      desc: '',
      address: '',
      rating: 0,
      location: { lat: 14.5770, lng: 121.0860 },
    } as any,
  ];

  it('returns null when too far from all destinations', () => {
    const coords = { latitude: 14.5000, longitude: 121.0000 };
    expect(findArrival(coords, destinations)).toBeNull();
  });

  it('returns the closest destination when within radius', () => {
    // Very close to d1 (Pasig Cathedral)
    const coords = { latitude: 14.5764, longitude: 121.0851 };
    const result = findArrival(coords, destinations);
    expect(result?.id).toBe('d1');
  });

  it('respects custom aiTriggerRadius', () => {
    const tight: GeofenceDestination[] = [
      {
        id: 'tight',
        name: 'Tiny',
        imageUrl: '',
        image: '',
        desc: '',
        address: '',
        rating: 0,
        location: { lat: 14.5800, lng: 121.0900 },
        aiTriggerRadius: 10, // very tight radius
      } as any,
    ];
    // ~500m away — should not trigger with 10m radius
    const coords = { latitude: 14.5764, longitude: 121.0851 };
    expect(findArrival(coords, tight)).toBeNull();
  });

  it('returns empty for empty destinations list', () => {
    expect(findArrival({ latitude: 14.5764, longitude: 121.0851 }, [])).toBeNull();
  });
});
