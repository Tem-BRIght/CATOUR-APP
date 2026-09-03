import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ firestore: { type: 'fake-firestore' } }));

import { formatDistanceLabel, describeRouteForPrompt, WalkingRoute } from './routingService';

describe('formatDistanceLabel', () => {
  it('formats meters for distances under 1km', () => {
    expect(formatDistanceLabel(500)).toBe('500 m');
    expect(formatDistanceLabel(999)).toBe('999 m');
  });

  it('formats kilometers for distances over 1km', () => {
    expect(formatDistanceLabel(1000)).toBe('1.0 km');
    expect(formatDistanceLabel(1500)).toBe('1.5 km');
    expect(formatDistanceLabel(2340)).toBe('2.3 km');
  });

  it('rounds meters to nearest integer', () => {
    expect(formatDistanceLabel(555)).toBe('555 m');
  });
});

describe('describeRouteForPrompt', () => {
  const walkingRoute: WalkingRoute = {
    path: [[14.58, 121.09], [14.59, 121.10]],
    distanceMeters: 1200,
    durationSeconds: 1500, // 25 minutes
    mode: 'walking',
    isRealRoute: true,
  };

  const drivingRoute: WalkingRoute = {
    ...walkingRoute,
    mode: 'driving',
    distanceMeters: 2500,
    durationSeconds: 300,
  };

  const fallbackRoute: WalkingRoute = {
    ...walkingRoute,
    isRealRoute: false,
  };

  it('formats walking route', () => {
    const result = describeRouteForPrompt(walkingRoute, 'Pasig Cathedral');
    expect(result).toContain('Walking route to Pasig Cathedral');
    expect(result).toContain('1.2 km');
    expect(result).toContain('25 min');
    expect(result).toContain('on foot');
  });

  it('formats driving route', () => {
    const result = describeRouteForPrompt(drivingRoute, 'Plaza Rizal');
    expect(result).toContain('Driving route to Plaza Rizal');
    expect(result).toContain('driving');
  });

  it('formats fallback (non-real) route differently', () => {
    const result = describeRouteForPrompt(fallbackRoute, 'Park');
    expect(result).toContain('Straight-line distance');
    expect(result).toContain('exact path not available');
  });
});
