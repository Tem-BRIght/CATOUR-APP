import { describe, expect, it } from 'vitest';
import { buildDirectionsRequest, getTravelModeValue, resolveDestinationCoordinates } from './directions';

describe('direction helpers', () => {
  it('resolves destination coordinates from supported Firestore shapes', () => {
    expect(resolveDestinationCoordinates({
      location: { lat: 14.576, lng: 121.085 },
    })).toEqual({ lat: 14.576, lng: 121.085 });

    expect(resolveDestinationCoordinates({
      locationCoords: { lat: 14.600, lng: 120.984 },
    })).toEqual({ lat: 14.6, lng: 120.984 });
  });

  it('builds a route request that updates with the current GPS coordinates', () => {
    const request = buildDirectionsRequest(
      { latitude: 14.57, longitude: 121.08 },
      { lat: 14.576, lng: 121.085 },
      'walking',
    );

    expect(getTravelModeValue('walking')).toBe('WALKING');
    expect(request.origin).toEqual({ lat: 14.57, lng: 121.08 });
    expect(request.destination).toEqual({ lat: 14.576, lng: 121.085 });
    expect(request.travelMode).toBe('WALKING');
  });
});
