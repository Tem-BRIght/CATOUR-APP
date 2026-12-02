import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildJoinedSessionFallbacks, resolveSessionForGuideSlot } from './sessionService';
import { checkTourBookingConflict, getUpcomingSlotsForTourType, hasTourTypeConflict } from './tourScheduleService';
import { getLatestTodaySlots } from '../pages/Settings/Tour/Tour';

const { updateDocMock, getDocMock, getDocsMock, addDocMock, setDocMock, runTransactionMock } = vi.hoisted(() => ({
  updateDocMock: vi.fn(),
  getDocMock: vi.fn(),
  getDocsMock: vi.fn().mockResolvedValue({ docs: [] }),
  addDocMock: vi.fn(),
  setDocMock: vi.fn(),
  runTransactionMock: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((db: unknown, path: string) => ({ db, path })),
  doc: vi.fn((db: unknown, path: string, id?: string) => ({ db, path, id })),
  documentId: vi.fn((doc: any) => doc?.id ?? ''),
  getFirestore: vi.fn(() => ({ type: 'fake-db' })),
  getDoc: getDocMock,
  setDoc: setDocMock,
  updateDoc: updateDocMock,
  addDoc: addDocMock,
  arrayUnion: vi.fn((value: unknown) => ({ __arrayUnion: value })),
  onSnapshot: vi.fn(),
  serverTimestamp: vi.fn(() => 'server-ts'),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: getDocsMock,
  runTransaction: runTransactionMock,
  Timestamp: class Timestamp {},
}));

beforeEach(() => {
  updateDocMock.mockReset();
  getDocMock.mockReset();
  getDocsMock.mockReset();
  getDocsMock.mockResolvedValue({ docs: [] });
  addDocMock.mockReset();
  setDocMock.mockReset();
  runTransactionMock.mockReset();
  vi.mocked(getUserProfile).mockReset();
});

vi.mock('../firebase', () => ({
  firestore: { type: 'fake-firestore' },
}));

vi.mock('./notificationsService', () => ({
  createNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./userProfileService', () => ({
  getUserProfile: vi.fn(),
}));

import { getUserProfile } from './userProfileService';

describe('tour booking conflict validation', () => {
  it('uses the direct slot sessionId and ignores legacy fuzzy time matching', () => {
    const assignedSessions = [
      {
        id: 'session-actual',
        guideId: 'guide-1',
        startTime: '2026-06-02T08:00:00.000Z',
        rawStatus: 'pending',
      },
      {
        id: 'session-other',
        guideId: 'guide-1',
        startTime: '2026-06-02T09:00:00.000Z',
        rawStatus: 'pending',
      },
    ] as any[];

    const directMatch = resolveSessionForGuideSlot('guide-1', {
      date: '2026-06-02',
      startTime: '08:00',
      sessionId: 'session-actual',
    }, assignedSessions);

    expect(directMatch?.id).toBe('session-actual');
    expect(resolveSessionForGuideSlot('guide-1', {
      date: '2026-06-02',
      startTime: '08:00',
    }, assignedSessions)).toBeNull();
  });

  it('blocks same tour type on the same date (1 tour type per day rule)', () => {
    const existing = [
      {
        status: 'pending',
        tourTypeId: 'food-tour',
        tourTypeName: 'Food Tour',
        date: '2026-08-28',
        startTime: '2026-08-28T09:00:00.000Z',
        endTime: '2026-08-28T11:00:00.000Z',
      },
    ];

    const result = checkTourBookingConflict(existing, {
      tourTypeId: 'food-tour',
      date: '2026-08-28',
      startTime: '14:00',
      endTime: '16:00',
    });

    expect(result.hasConflict).toBe(true);
    expect(result.type).toBe('same_tour_type_same_day');
  });

  it('allows same tour type on a different date', () => {
    const existing = [
      {
        status: 'pending',
        tourTypeId: 'food-tour',
        tourTypeName: 'Food Tour',
        date: '2026-08-28',
        startTime: '2026-08-28T09:00:00.000Z',
        endTime: '2026-08-28T11:00:00.000Z',
      },
    ];

    const result = checkTourBookingConflict(existing, {
      tourTypeId: 'food-tour',
      date: '2026-08-29',
      startTime: '09:00',
      endTime: '11:00',
    });

    expect(result.hasConflict).toBe(false);
  });

  it('blocks different tour type if date and time overlap', () => {
    const existing = [
      {
        status: 'pending',
        tourTypeId: 'city-tour',
        tourTypeName: 'City Walking Tour',
        date: '2026-08-28',
        startTime: new Date('2026-08-28T09:00:00').toISOString(),
        endTime: new Date('2026-08-28T11:00:00').toISOString(),
      },
    ];

    // Attempting to join Food Tour from 10:00 to 12:00 on the same date (overlaps 10:00-11:00)
    const result = checkTourBookingConflict(existing, {
      tourTypeId: 'food-tour',
      date: '2026-08-28',
      startTime: '10:00',
      endTime: '12:00',
    });

    expect(result.hasConflict).toBe(true);
    expect(result.type).toBe('time_overlap');
  });

  it('allows different tour type on the same date if times do not overlap', () => {
    const existing = [
      {
        status: 'pending',
        tourTypeId: 'city-tour',
        tourTypeName: 'City Walking Tour',
        date: '2026-08-28',
        startTime: new Date('2026-08-28T09:00:00').toISOString(),
        endTime: new Date('2026-08-28T11:00:00').toISOString(),
      },
    ];

    // Attempting to join Food Tour in afternoon 14:00 to 16:00 (no overlap)
    const result = checkTourBookingConflict(existing, {
      tourTypeId: 'food-tour',
      date: '2026-08-28',
      startTime: '14:00',
      endTime: '16:00',
    });

    expect(result.hasConflict).toBe(false);
  });

  it('ignores cancelled sessions when checking conflicts', () => {
    const existing = [
      {
        status: 'Cancelled',
        tourTypeId: 'city-tour',
        tourTypeName: 'City Walking Tour',
        date: '2026-08-28',
        startTime: '2026-08-28T09:00:00.000Z',
        endTime: '2026-08-28T11:00:00.000Z',
      },
    ];

    const result = checkTourBookingConflict(existing, {
      tourTypeId: 'city-tour',
      date: '2026-08-28',
      startTime: '09:00',
      endTime: '11:00',
    });

    expect(result.hasConflict).toBe(false);
  });

  it('falls back to legacy guide availability when no published session sets exist', async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const dateKey = tomorrow.toISOString().slice(0, 10);

    // No published session sets: getTourTypesFromSessionSets still reads
    // tourGuides once for guide-photo enrichment before returning empty.
    getDocsMock.mockResolvedValueOnce({ docs: [] }); // tourSessionSets (published)
    getDocsMock.mockResolvedValueOnce({ docs: [] }); // tourGuides (photo enrichment)
    getDocsMock.mockResolvedValueOnce({
      docs: [{
        id: 'city-tour',
        data: () => ({ destinations: ['dest-1'] }),
      }],
    });
    getDocsMock.mockResolvedValueOnce({
      docs: [{
        id: 'guide-1',
        data: () => ({
          firstName: 'Ana',
          lastName: 'Guide',
          tourTypeIds: ['city-tour'],
          assignedDestId: 'dest-1',
          assignedDestName: 'Old Town',
          availabilitySlots: [{
            date: dateKey,
            startTime: '09:00',
            endTime: '11:00',
            maxSpots: 4,
            bookedCount: 1,
            joinedUserIds: ['user-2'],
          }],
        }),
      }],
    });

    const result = await getUpcomingSlotsForTourType('city-tour');

    expect(result).toHaveLength(1);
    expect(result[0].date).toBe(dateKey);
    expect(result[0].slots[0].guideId).toBe('guide-1');
    expect(result[0].slots[0].startTime).toBe('09:00');
  });

  it('blocks joinTour when the tourist has a same-day scheduling conflict', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({ emailVerified: true } as any);
    const conflictDate = new Date();
    conflictDate.setDate(conflictDate.getDate() + 1);
    const dateKey = conflictDate.toISOString().slice(0, 10);
    const startIso = new Date(`${dateKey}T09:00:00`).toISOString();
    const endIso = new Date(`${dateKey}T11:00:00`).toISOString();

    getDocsMock.mockResolvedValueOnce({
      docs: [{
        data: () => ({
          status: 'pending',
          tourTypeId: 'food',
          tourTypeName: 'Food Tour',
          date: dateKey,
          startTime: startIso,
          endTime: endIso,
        }),
      }],
    });

    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ status: 'published', destinationIds: ['dest-1'], destinationNames: ['Destination'] }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            date: dateKey,
            startTime: '10:00',
            endTime: '12:00',
            maxSpots: 10,
            bookedCount: 0,
            joinedUserIds: [],
            status: 'open',
          }),
        }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));

    const { joinTour } = await import('./tourScheduleService');

    await expect(joinTour('tourist-1', 'guide-1', 0, 'food', 'Food Tour', {
      name: 'Tourist One',
      email: 'one@example.com',
    })).rejects.toThrow(/tour type per day|scheduling conflict/);
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('rejects joining an archived session set', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({ emailVerified: true } as any);
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: 'archived' }) })
        .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: 'open' }) }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));

    const { joinTour } = await import('./tourScheduleService');
    await expect(joinTour('tourist-1', 'set-1', 'slot-1', 'food', 'Food Tour', {
      name: 'Tourist One', email: 'one@example.com',
    })).rejects.toThrow('no longer available');
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('rejects joining a closed session slot', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({ emailVerified: true } as any);
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: 'published' }) })
        .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: 'closed' }) }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));

    const { joinTour } = await import('./tourScheduleService');
    await expect(joinTour('tourist-1', 'set-1', 'slot-1', 'food', 'Food Tour', {
      name: 'Tourist One', email: 'one@example.com',
    })).rejects.toThrow('no longer available');
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('includes guide slot joins even when the session document is missing', () => {
    const existingSessions = [
      {
        id: 'session-existing',
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        startTime: '2026-06-01T08:00:00.000Z',
        tourists: [],
        touristUids: ['other-user'],
        status: 'pending',
        createdAt: '2026-06-01T00:00:00.000Z',
      },
    ] as any[];

    const fallback = buildJoinedSessionFallbacks('current-user', existingSessions, [
      {
        guideId: 'guide-2',
        guideName: 'Guide Two',
        destinationId: 'dest-2',
        destinationName: 'Beach Run',
        tourTypeId: 'tour-type-2',
        tourTypeName: 'Beach Tour',
        startTime: '2026-06-02T09:00:00.000Z',
        endTime: '2026-06-02T10:00:00.000Z',
        date: '2026-06-02',
        joinedUserIds: ['current-user'],
      },
    ]);

    expect(fallback).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          destinationName: 'Beach Run',
          guideName: 'Guide Two',
          tourTypeName: 'Beach Tour',
          touristUids: ['current-user'],
        }),
      ])
    );
  });

  it('keeps only the latest today slot for a tour type', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-02T12:00:00'));

    try {
      const type = {
      id: 'tour-type-1',
      name: 'City Tour',
      places: [],
      guides: [
        {
          guideId: 'guide-1',
          guideName: 'Guide One',
          destinationName: 'Old Town',
          destinationId: 'dest-1',
          date: '2026-06-02',
          slots: [
            { startTime: '08:00', endTime: '09:00', maxSpots: 10, bookedCount: 2, joinedUserIds: [], date: '2026-06-02', rawIndex: 0 },
            { startTime: '11:30', endTime: '12:30', maxSpots: 10, bookedCount: 1, joinedUserIds: [], date: '2026-06-02', rawIndex: 1 },
          ],
        },
        {
          guideId: 'guide-2',
          guideName: 'Guide Two',
          destinationName: 'Beach Road',
          destinationId: 'dest-2',
          date: '2026-06-02',
          slots: [
            { startTime: '10:00', endTime: '11:00', maxSpots: 8, bookedCount: 3, joinedUserIds: [], date: '2026-06-02', rawIndex: 0 },
          ],
        },
      ],
      } as any;

      const todaySlots = getLatestTodaySlots(type);

      expect(todaySlots).toHaveLength(3);
      expect(todaySlots.map((slot) => slot.startTime)).toEqual(['08:00', '10:00', '11:30']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps cancelled sessions visible so tourists can see the cancellation reason', () => {
    const existingSessions = [
      {
        id: 'session-cancelled',
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        startTime: '2026-06-01T08:00:00.000Z',
        tourists: [],
        touristUids: ['current-user'],
        status: 'Cancelled',
        cancelReason: 'Guide was unavailable',
        createdAt: '2026-06-01T00:00:00.000Z',
      },
    ] as any[];

    const fallback = buildJoinedSessionFallbacks('current-user', existingSessions, []);

    expect(fallback).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'session-cancelled',
          status: 'Cancelled',
          cancelReason: 'Guide was unavailable',
        }),
      ])
    );
  });

  it('keeps cancelled and rejoined registrations as separate history entries', async () => {
    const { expandUserRegistrations } = await import('./sessionService');
    const entries = expandUserRegistrations({
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:00:00.000Z', status: 'Cancelled', cancelReason: 'Plans changed' },
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:30:00.000Z', status: 'Joined' },
      ],
      touristUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    }, 'current-user');

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ status: 'pending', sourceSessionId: 'session-1' });
    expect(entries[1]).toMatchObject({ status: 'Cancelled', cancelReason: 'Plans changed', sourceSessionId: 'session-1' });
    expect(entries[0].id).not.toBe(entries[1].id);
  });

  it('keeps a cancelled guide-slot history item visible even after the slot frees up', () => {
    const cancelledFallback = buildJoinedSessionFallbacks('current-user', [], [
      {
        guideId: 'guide-2',
        guideName: 'Guide Two',
        destinationId: 'dest-2',
        destinationName: 'Beach Run',
        tourTypeId: 'tour-type-2',
        tourTypeName: 'Beach Tour',
        startTime: '2026-06-02T09:00:00.000Z',
        endTime: '2026-06-02T10:00:00.000Z',
        date: '2026-06-02',
        joinedUserIds: [],
        cancelledUserIds: ['current-user'],
        cancelReason: 'Plans changed',
        cancelledAt: '2026-06-02T08:00:00.000Z',
      },
    ] as any[]);

    expect(cancelledFallback).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          destinationName: 'Beach Run',
          guideName: 'Guide Two',
          status: 'Cancelled',
          cancelReason: 'Plans changed',
          touristUids: ['current-user'],
        }),
      ])
    );
  });

  it('ignores stale cancelledUids metadata when the latest session tourist entry is still joined', () => {
    const session = {
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [{ uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:30:00.000Z', status: 'Joined' }],
      touristUids: ['current-user'],
      cancelledUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    const result = buildJoinedSessionFallbacks('current-user', [session], []);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'session-1',
      status: 'pending',
      touristUids: ['current-user'],
    });
  });

  it('ignores a stale cancelled slot fallback when the user rejoined the same tour', () => {
    const session = {
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [{ uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:30:00.000Z', status: 'Joined' }],
      touristUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    const result = buildJoinedSessionFallbacks('current-user', [session], [{
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      date: '2026-06-01',
      startTime: '08:00',
      endTime: '09:00',
      joinedUserIds: [],
      cancelledUserIds: ['current-user'],
      cancelledUids: ['current-user'],
      cancelReason: 'Plans changed',
      cancelledAt: '2026-06-01T07:00:00.000Z',
    }]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'session-1',
      status: 'pending',
      touristUids: ['current-user'],
    });
  });

  it('prefers a rejoined slot over stale cancelled metadata when both arrays still contain the user', () => {
    const result = buildJoinedSessionFallbacks('current-user', [], [{
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      tourTypeId: 'tour-type-1',
      tourTypeName: 'Heritage Walk',
      date: '2026-06-01',
      startTime: '08:00',
      endTime: '09:00',
      joinedUserIds: ['current-user'],
      cancelledUserIds: ['current-user'],
      cancelledUids: ['current-user'],
      cancelReason: 'Old cancellation',
      cancelledAt: '2026-06-01T07:00:00.000Z',
    }]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'slot:guide-1:2026-06-01:08:00',
      status: 'pending',
      touristUids: ['current-user'],
      cancelReason: undefined,
      cancelledAt: undefined,
    });
  });

  it('prefers the newest registration when the tourist was cancelled after joining', async () => {
    const { expandUserRegistrations } = await import('./sessionService');
    const entries = expandUserRegistrations({
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:00:00.000Z', status: 'Joined' },
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:30:00.000Z', status: 'Cancelled', cancelReason: 'Plans changed' },
      ],
      touristUids: ['current-user'],
      cancelledUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    }, 'current-user');

    expect(entries[0]).toMatchObject({
      status: 'Cancelled',
      cancelReason: 'Plans changed',
      sourceSessionId: 'session-1',
    });
  });

  it('allows a rejoin when the latest registration for the tourist is cancelled', async () => {
    const session = {
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:00:00.000Z', status: 'Joined' },
        { uid: 'current-user', name: 'Tourist', email: '', joinedAt: '2026-06-01T07:30:00.000Z', status: 'Cancelled', cancelReason: 'Plans changed' },
      ],
      touristUids: ['current-user'],
      cancelledUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    getDocMock
      .mockResolvedValueOnce({ exists: () => true, data: () => session })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({
        ...session,
        tourists: [
          { uid: 'current-user', name: 'Tourist', email: 'tourist@example.com', joinedAt: '2026-06-01T08:00:00.000Z', status: 'Joined' },
        ],
      }) });

    const { addTouristToSession } = await import('./sessionService');
    await addTouristToSession('session-1', {
      uid: 'current-user',
      name: 'Tourist',
      email: 'tourist@example.com',
      joinedAt: '2026-06-01T08:00:00.000Z',
    });

    expect(runTransactionMock).toHaveBeenCalled();
  });

  it('treats missing or insufficient permissions as a safe profile fallback', async () => {
    vi.mocked(getUserProfile).mockRejectedValueOnce(new Error('Missing or insufficient permissions.'));

    const { getSession } = await import('./sessionService');
    const session = {
      id: 'session-1',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-06-01T08:00:00.000Z',
      tourists: [{ uid: 'tourist-1', name: 'Tourist One', email: 'one@example.com', joinedAt: '2026-08-23T09:00:00.000Z' }],
      touristUids: ['tourist-1'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    getDocMock.mockResolvedValueOnce({ exists: () => true, data: () => session });

    // batchGetSessionProfiles calls getDocs for user profiles
    getDocsMock.mockResolvedValueOnce({
      docs: [{
        id: 'tourist-1',
        data: () => ({ email: 'one@example.com', name: { firstname: 'Tourist', surname: 'One' } }),
      }],
    });

    const result = await getSession('session-1');

    expect(result).not.toBeNull();
    expect(result?.tourists[0]).toMatchObject({ uid: 'tourist-1', name: 'Tourist One', email: 'one@example.com' });
  });

  it('rejects check-in when the tourist is not registered', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({ status: 'pending', touristUids: ['registered-user'] }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { checkInTouristToSession } = await import('./sessionService');

    await expect(checkInTouristToSession('session-1', 'unregistered-user'))
      .rejects.toThrow('not registered');
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('marks a registered tourist checked-in in the shared roster', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          status: 'active',
          touristUids: ['registered-user'],
          checkedInUids: [],
          tourists: [{ uid: 'registered-user', name: 'Registered Tourist', status: 'Joined' }],
        }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { checkInTouristToSession } = await import('./sessionService');
    await checkInTouristToSession('session-1', 'registered-user');

    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        checkedInUids: ['registered-user'],
        tourists: [expect.objectContaining({ uid: 'registered-user', status: 'Checked-In' })],
      }),
    );
  });

  it('does not check in a retained cancelled roster entry', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          status: 'active',
          touristUids: ['registered-user'],
          cancelledUids: [],
          checkedInUids: [],
          tourists: [
            { uid: 'registered-user', name: 'Old Registration', status: 'Cancelled' },
            { uid: 'registered-user', name: 'Fresh Registration', status: 'Joined' },
          ],
        }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { checkInTouristToSession } = await import('./sessionService');
    await checkInTouristToSession('session-1', 'registered-user');

    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tourists: [
          expect.objectContaining({ uid: 'registered-user', name: 'Old Registration', status: 'Cancelled' }),
          expect.objectContaining({ uid: 'registered-user', name: 'Fresh Registration', status: 'Checked-In' }),
        ],
      }),
    );
  });

  it('self-heals a slot-only reservation during QR check-in', async () => {
    // A join whose session-mirror sync failed leaves the tourist on the slot
    // but NOT in the session doc — a scan must still work.
    const preSession = {
      id: 'set-setA-slotX',
      setId: 'setA',
      slotId: 'slotX',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      status: 'pending',
      touristUids: [],
      tourists: [],
      checkedInUids: [],
    } as any;
    const sessionAfterSelfHeal = {
      ...preSession,
      touristUids: ['current-user'],
      tourists: [{ uid: 'current-user', name: 'Ramil Manandeg', status: 'Joined' }],
    } as any;

    // Preflight reads: session doc, then the tourSessionSets slot.
    getDocMock
      .mockResolvedValueOnce({ exists: () => true, data: () => preSession })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ joinedUserIds: ['current-user'] }) });

    vi.mocked(getUserProfile).mockResolvedValue({
      name: { firstname: 'Ramil', surname: 'Manandeg' },
      email: 'r@example.com',
    } as any);

    let checkInUpdate: Record<string, unknown> | null = null;
    runTransactionMock
      // Self-heal: add the tourist with a join-shaped update.
      .mockImplementationOnce(async (_db: unknown, cb: (tx: any) => Promise<void>) => {
        const tx = {
          get: vi.fn().mockResolvedValue({ exists: () => true, data: () => preSession }),
          update: vi.fn(),
        };
        await cb(tx);
      })
      // Main check-in transaction.
      .mockImplementationOnce(async (_db: unknown, cb: (tx: any) => Promise<void>) => {
        const tx = {
          get: vi.fn().mockResolvedValue({ exists: () => true, data: () => sessionAfterSelfHeal }),
          update: vi.fn((_ref: unknown, payload: Record<string, unknown>) => { checkInUpdate = payload; }),
        };
        await cb(tx);
        return { ...sessionAfterSelfHeal, ...(checkInUpdate || {}) };
      });

    const { checkInTouristToSession } = await import('./sessionService');
    await checkInTouristToSession('set-setA-slotX', 'current-user');

    expect(checkInUpdate).toMatchObject({
      checkedInUids: ['current-user'],
      tourists: [expect.objectContaining({ uid: 'current-user', status: 'Checked-In' })],
    });
  });
});

describe('session lifecycle logging', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDocMock.mockResolvedValue({
      exists: () => true,
      data: () => ({
        id: 'tour-1',
        destinationName: 'Old Town Walk',
        status: 'pending',
        tourists: [],
        guideId: 'guide-1',
        guideName: 'Guide One',
      }),
    });
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: any) => Promise<unknown>) => {
      const transaction = {
        get: vi.fn().mockResolvedValue({
          exists: () => true,
          data: () => ({
            id: 'tour-1',
            destinationName: 'Old Town Walk',
            status: 'pending',
            tourists: [],
            guideId: 'guide-1',
            guideName: 'Guide One',
          }),
        }),
        update: vi.fn((_, update) => updateDocMock(_, update)),
      };
      return callback(transaction);
    });
  });

  it('writes a real startTime and a started activity event when a tour begins', async () => {
    const { updateSessionStatus } = await import('./sessionService');

    await updateSessionStatus('tour-1', 'active');

    expect(updateDocMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      status: 'active',
      startTime: expect.any(String),
    }));

    expect(addDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'activityLog' }),
      expect.objectContaining({
        type: 'started',
        title: expect.stringContaining('Tour Started'),
        sessionId: 'tour-1',
      })
    );
  });

  it('logs a destination check-in when a stop is marked visited', async () => {
    const { markStopVisited } = await import('./sessionService');

    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        id: 'tour-1',
        data: () => ({
        status: 'active',
        completedStops: [],
        destinationName: 'Old Town Walk',
        guideName: 'Guide One',
        checkedInUids: ['tourist-1'],
        tourists: [
          { uid: 'tourist-1', name: 'Tourist One', email: 'one@example.com', joinedAt: '2026-08-23T09:00:00.000Z' },
        ],
        }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));
    getDocMock.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ title: 'Pasig Museum' }),
    });

    await markStopVisited('tour-1', 'dest-42');

    expect(transaction.update).toHaveBeenCalledWith(expect.anything(), {
      completedStops: { __arrayUnion: 'dest-42' },
    });
    expect(updateDocMock).toHaveBeenCalledWith(expect.anything(), {
      visitedStops: {
        __arrayUnion: expect.objectContaining({
          destinationId: 'dest-42',
          destinationName: 'Pasig Museum',
          touristUids: ['tourist-1'],
          tourists: [expect.objectContaining({ uid: 'tourist-1' })],
        }),
      },
    });

    expect(setDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'tour-1__dest-42__tourist-1' }),
      expect.objectContaining({
        sessionId: 'tour-1',
        userId: 'tourist-1',
        destinationId: 'dest-42',
      }),
      { merge: true },
    );

    expect(addDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'activityLog' }),
      expect.objectContaining({
        type: 'checkin',
        title: expect.stringContaining('Destination visited: Pasig Museum'),
        sessionId: 'tour-1',
        extra: expect.objectContaining({
          touristUids: ['tourist-1'],
          touristCount: 1,
        }),
      })
    );
  });

  it('preserves a cancelled tourist and decrements only the matching slot', async () => {
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            status: 'pending',
            guideId: 'guide-1',
            startTime: new Date('2026-06-01T08:00:00').toISOString(),
            touristUids: ['tourist-1', 'tourist-2'],
            checkedInUids: [],
            tourists: [
              { uid: 'tourist-1', name: 'One', status: 'Joined' },
              { uid: 'tourist-2', name: 'Two', status: 'Joined' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            availabilitySlots: [{
              date: '2026-06-01', startTime: '08:00', endTime: '09:00',
              bookedCount: 2, sessionCount: 2, joinedUserIds: ['tourist-1', 'tourist-2'],
            }],
          }),
        }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('session-1', 'tourist-1', 'Plans changed');

    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        touristUids: ['tourist-1', 'tourist-2'],
        cancelledUids: ['tourist-1'],
        tourists: [
          expect.objectContaining({ uid: 'tourist-1', status: 'Cancelled', cancelReason: 'Plans changed' }),
          expect.objectContaining({ uid: 'tourist-2', status: 'Joined' }),
        ],
      })
    );
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ availabilitySlots: [expect.objectContaining({ bookedCount: 1, sessionCount: 1 })] })
    );
  });

  it('does not create a second analytics visit for an already visited stop', async () => {
    const { markStopVisited } = await import('./sessionService');
    const transaction = {
      get: vi.fn().mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'active', completedStops: ['dest-42'], tourists: [], checkedInUids: [] }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    await markStopVisited('tour-1', 'dest-42');

    expect(updateDocMock).not.toHaveBeenCalled();
    expect(setDocMock).not.toHaveBeenCalled();
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it('rejects destination progress before the guide starts the session', async () => {
    const { markStopVisited } = await import('./sessionService');
    const transaction = {
      get: vi.fn().mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'pending', completedStops: [], tourists: [], checkedInUids: [] }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    await expect(markStopVisited('tour-1', 'dest-42')).rejects.toThrow('not active');
  });

  it('stores the cancellation reason when a tour is cancelled', async () => {
    const { updateSessionStatus } = await import('./sessionService');

    await updateSessionStatus('tour-1', 'Cancelled', 'Guide was unavailable');

    expect(updateDocMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      status: 'Cancelled',
      cancelReason: 'Guide was unavailable',
      cancelledAt: expect.any(String),
    }));
  });

  it('allows an active tour to be cancelled with a reason', async () => {
    const { updateSessionStatus } = await import('./sessionService');
    const transactionUpdate = vi.fn();
    runTransactionMock.mockImplementation(async (_db, callback) => callback({
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          id: 'tour-1',
          status: 'active',
          destinationName: 'City Center',
          guideName: 'Guide One',
          tourists: [],
          startTime: '2026-09-25T08:00:00.000Z',
        }),
      }),
      update: transactionUpdate,
    }));

    await updateSessionStatus('tour-1', 'Cancelled', 'Emergency closure');

    expect(transactionUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      status: 'Cancelled',
      cancelReason: 'Emergency closure',
      cancelledAt: expect.any(String),
      endTime: expect.any(String),
    }));
  });
});

describe('buildJoinedSessionFallbacks timezone-proof slot coverage', () => {
  it('does not add a duplicate slot: row when a session-set session already exists (setId::slotId match)', () => {
    const session = {
      id: 'set-setA-slotX',
      setId: 'setA',
      slotId: 'slotX',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      // Stored as UTC. In a UTC+8 device the wall clock was 08:00 — the same
      // wall clock the slot below declares. The old coverage check compared
      // UTC-normalized timestamps, so this used to produce a duplicate row.
      startTime: '2026-06-01T00:00:00.000Z',
      tourists: [{ uid: 'current-user', name: 'Tourist', joinedAt: '2026-06-01T00:05:00.000Z', status: 'Joined' }],
      touristUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    const result = buildJoinedSessionFallbacks('current-user', [session], [
      {
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        tourTypeId: 'type-1',
        tourTypeName: 'Heritage',
        setId: 'setA',
        slotId: 'slotX',
        date: '2026-06-01',
        startTime: '08:00',
        endTime: '09:00',
        joinedUserIds: ['current-user'],
      } as any,
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['set-setA-slotX']);
  });

  it('suppresses the slot-set fallback when the real session uses the legacy set-{setId}-{slotId} id', () => {
    // Old session-set docs predate the setId/slotId fields — only the
    // deterministic id (set-{setId}-{slotId}) identifies the slot. Without
    // deriving the identity from the id, the tourist saw a phantom
    // "Reserved" fallback row next to the real (checked-in) session.
    const session = {
      id: 'set-setA-slotX',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      startTime: '2026-09-04T12:30:00.000Z',
      tourists: [{ uid: 'current-user', name: 'Tourist', status: 'Checked-In' }],
      touristUids: ['current-user'],
      checkedInUids: ['current-user'],
      status: 'pending',
    } as any;

    const result = buildJoinedSessionFallbacks('current-user', [session], [
      {
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        setId: 'setA',
        slotId: 'slotX',
        date: '2026-09-04',
        startTime: '20:30',
        endTime: '21:00',
        joinedUserIds: ['current-user'],
      } as any,
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['set-setA-slotX']);
  });

  it('suppresses a legacy fallback row when the session stores the raw slotKey', () => {
    const session = {
      id: 'TOUR-2026-0000-0042',
      guideId: 'guide-1',
      guideName: 'Guide One',
      destinationId: 'dest-1',
      destinationName: 'Old Town',
      slotKey: 'guide-1::2026-06-01::08:00',
      startTime: '2026-06-01T00:00:00.000Z', // wall clock 08:00 on a UTC+8 device
      tourists: [{ uid: 'current-user', name: 'Tourist', joinedAt: '2026-06-01T00:05:00.000Z', status: 'Joined' }],
      touristUids: ['current-user'],
      status: 'pending',
      createdAt: '2026-06-01T00:00:00.000Z',
    } as any;

    const result = buildJoinedSessionFallbacks('current-user', [session], [
      {
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        date: '2026-06-01',
        startTime: '08:00',
        endTime: '09:00',
        joinedUserIds: ['current-user'],
        cancelledUserIds: ['current-user'],
        cancelReason: 'Stale cancellation',
      } as any,
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['TOUR-2026-0000-0042']);
  });

  it('still shows a fallback row when no session document covers the joined slot', () => {
    const result = buildJoinedSessionFallbacks('current-user', [], [
      {
        guideId: 'guide-2',
        guideName: 'Guide Two',
        destinationId: 'dest-2',
        destinationName: 'Beach Run',
        tourTypeId: 'type-2',
        tourTypeName: 'Beach Tour',
        date: '2026-06-02',
        startTime: '09:00',
        endTime: '10:00',
        joinedUserIds: ['current-user'],
      } as any,
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'slot:guide-2:2026-06-02:09:00',
      status: 'pending',
      touristUids: ['current-user'],
    });
  });
});

describe('check-in → admin bookings mirror', () => {
  it('upserts the bookings/{sessionId} mirror after a successful check-in', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          id: 'session-1',
          guideId: 'guide-1',
          guideName: 'Guide One',
          destinationId: 'dest-1',
          destinationName: 'Old Town',
          startTime: '2026-06-01T08:00:00.000Z',
          status: 'active',
          touristUids: ['registered-user'],
          checkedInUids: [],
          tourists: [{ uid: 'registered-user', name: 'Registered Tourist', status: 'Joined' }],
        }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { checkInTouristToSession } = await import('./sessionService');
    await checkInTouristToSession('session-1', 'registered-user');

    expect(setDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'bookings', id: 'session-1' }),
      expect.objectContaining({
        tourists: 1, // joined (non-cancelled) roster
        checkedInCount: 1, // actual attendance after the scan
        guideName: 'Guide One',
        updatedAt: expect.any(String),
      }),
      expect.anything(),
    );
  });
});

describe('session-set slot fallback cancellation', () => {
  it('builds a slot-set: fallback id that carries the set/slot identity', () => {
    const result = buildJoinedSessionFallbacks('current-user', [], [
      {
        guideId: 'guide-1',
        guideName: 'Guide One',
        destinationId: 'dest-1',
        destinationName: 'Old Town',
        tourTypeId: 'type-1',
        tourTypeName: 'Culinary',
        setId: 'setA',
        slotId: 'slotX',
        date: '2026-09-04',
        startTime: '20:30',
        endTime: '21:00',
        joinedUserIds: ['current-user'],
      } as any,
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('slot-set:setA:slotX');
  });

  it('cancels the tourSessionSets slot reservation when no session doc exists', async () => {
    getDocMock.mockResolvedValue({ exists: () => false });

    const callOrder: string[] = [];
    const transaction = {
      get: vi.fn()
        .mockImplementationOnce(() => {
          callOrder.push('get:slot');
          return Promise.resolve({
            exists: () => true,
            data: () => ({
              date: '2026-09-04',
              startTime: '20:30',
              endTime: '21:00',
              maxSpots: 10,
              bookedCount: 3,
              sessionCount: 3,
              status: 'open',
              joinedUserIds: ['current-user', 'other-user'],
              cancelledUids: [],
            }),
          });
        })
        .mockImplementationOnce(() => {
          callOrder.push('get:set');
          return Promise.resolve({
            exists: () => true,
            data: () => ({
              guideId: 'guide-1',
              guideName: 'Guide One',
              destinationIds: ['dest-1'],
              destinationNames: ['Old Town'],
              tourTypeId: 'type-1',
              tourTypeName: 'Heritage',
            }),
          });
        })
        .mockImplementationOnce(() => {
          callOrder.push('get:session');
          return Promise.resolve({ exists: () => false });
        }),
      update: vi.fn((..._args: unknown[]) => { callOrder.push('write:update'); }),
      set: vi.fn((..._args: unknown[]) => { callOrder.push('write:set'); }),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed');

    // Only the three keys the tourist slot-update rule permits are written:
    // joinedUserIds / bookedCount / status. Cancel metadata cannot be stored on
    // the slot by a tourist (rules forbid it).
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      {
        joinedUserIds: ['other-user'],
        bookedCount: 2,
        status: 'open',
      },
    );
    // Firestore requires every read before any write inside a transaction —
    // this was broken before (reads after the slot write) and surfaced as
    // "Firestore transactions require all reads to be executed before all
    // writes" in the app.
    const lastRead = callOrder.lastIndexOf('get:session');
    const firstWrite = callOrder.findIndex((op) => op.startsWith('write:'));
    expect(lastRead).toBeGreaterThanOrEqual(0);
    expect(firstWrite).toBeGreaterThan(lastRead);

    // The cancellation IS persisted on the deterministic session doc so the
    // tourist's history keeps a visible "Cancelled" row instead of the row
    // vanishing once the seat is freed.
    expect(transaction.set).toHaveBeenCalledTimes(1);
    const created = transaction.set.mock.calls[0][1];
    expect(created).toMatchObject({
      setId: 'setA',
      slotId: 'slotX',
      guideId: 'guide-1',
      guideName: 'Guide One',
      touristUids: ['current-user'],
      cancelledUids: ['current-user'],
      status: 'pending',
      tourists: [{
        uid: 'current-user',
        status: 'Cancelled',
        cancelReason: 'Plans changed',
      }],
    });
  });

  it('resolves and cancels the real sequential session when the slot stores its sessionId', async () => {
    // Regression: a tourist who joins a published slot BEFORE the guide
    // generates the QR ends up in the sequential TOUR-... session the slot's
    // sessionId points at — not the deterministic set-{setId}-{slotId} doc.
    // The old slot-set cancel only looked at the deterministic doc, so the
    // seat was freed but the real session kept the tourist as Joined/pending:
    // History stayed "Reserved" and the availability modal stayed "CONFLICT"
    // after the success toast.
    const sequentialSession = {
      id: 'TOUR-2026-0042',
      status: 'pending',
      guideId: 'guide-1',
      setId: 'setA',
      slotId: 'slotX',
      startTime: new Date('2026-09-04T20:30:00').toISOString(),
      touristUids: ['current-user'],
      checkedInUids: [],
      tourists: [{ uid: 'current-user', name: 'Current', status: 'Joined' }],
    };
    // Pre-cancel lookups: deterministic doc (missing), slot (carries the
    // sequential session id).
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ sessionId: 'TOUR-2026-0042', joinedUserIds: ['current-user'] }) })
      // The recursive session-doc cancel re-reads the real session doc.
      .mockResolvedValueOnce({ exists: () => true, data: () => sequentialSession });

    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => sequentialSession,
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            date: '2026-09-04',
            startTime: '20:30',
            endTime: '21:00',
            maxSpots: 10,
            bookedCount: 3,
            status: 'open',
            joinedUserIds: ['current-user', 'other-user'],
          }),
        }),
      update: vi.fn(),
      set: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed');

    // The REAL sequential session doc gets the cancellation (tourist status
    // flips to Cancelled), not just the slot seat.
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        cancelledUids: ['current-user'],
        tourists: [
          expect.objectContaining({ uid: 'current-user', status: 'Cancelled', cancelReason: 'Plans changed' }),
        ],
      })
    );
    // And the slot seat is freed with the rule-permitted keys.
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      {
        joinedUserIds: ['other-user'],
        bookedCount: 2,
        status: 'open',
      },
    );
    // No phantom deterministic session doc should be created.
    expect(transaction.set).not.toHaveBeenCalled();
  });

  it('cancels a session-set reservation when the tourist is in the session doc but not the slot joinedUserIds', async () => {
    // Scenario: the tourist's registration lives on the REAL session doc
    // (e.g. joined via QR scan / session mirror), but the slot's
    // joinedUserIds was never (or no longer) updated — history shows
    // Reserved, the modal shows CONFLICT, and cancel must still work by
    // cancelling the session doc instead of throwing "You are not joined".
    const realSession = {
      id: 'TOUR-2026-0099',
      status: 'pending',
      guideId: 'guide-1',
      setId: 'setA',
      slotId: 'slotX',
      startTime: new Date('2026-10-05T02:00:00').toISOString(),
      touristUids: ['current-user'],
      tourists: [{ uid: 'current-user', name: 'Current', status: 'Joined' }],
    };

    // Pre-cancel: deterministic doc missing; slot carries no sessionId;
    // but the real sequential session is discovered via the slot's sessionId.
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })                       // set-setA-slotX
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ sessionId: 'TOUR-2026-0099', joinedUserIds: [] }),   // slot
      })
      .mockResolvedValueOnce({ exists: () => true, data: () => realSession }); // TOUR-2026-0099

    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => realSession })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ date: '2026-10-05', startTime: '10:00', endTime: '12:00', maxSpots: 10, bookedCount: 1, status: 'open', joinedUserIds: [] }),
        }),
      update: vi.fn(),
      set: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed');

    // The session-doc cancellation went through — tourist marked Cancelled,
    // no "You are not joined to this tour".
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        cancelledUids: ['current-user'],
        tourists: [expect.objectContaining({ uid: 'current-user', status: 'Cancelled' })],
      })
    );
  });

  it('finds the real session via the user\'s own registrations when the slot has no sessionId', async () => {
    // Scenario: the tourist's registration lives on a real session doc
    // (setId/slotId stamped) but the slot was never linked (no sessionId
    // field) and the slot's joinedUserIds no longer lists the user (seat
    // freed by a partial earlier cancel). History shows Reserved; cancel
    // must resolve the session through the user's own session query.
    const realSessionData = {
      id: 'TOUR-2026-0101',
      status: 'pending',
      guideId: 'guide-1',
      setId: 'setA',
      slotId: 'slotX',
      startTime: new Date('2026-10-05T02:00:00').toISOString(),
      touristUids: ['current-user'],
      tourists: [{ uid: 'current-user', name: 'Current', status: 'Joined' }],
    };
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })                                    // set-setA-slotX
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ joinedUserIds: [] }) }) // slot (no sessionId)
      .mockResolvedValueOnce({ exists: () => true, data: () => realSessionData })         // recursion: session doc
      .mockResolvedValueOnce({ exists: () => true, data: () => realSessionData });         // post-cancel getSession
    getDocsMock.mockResolvedValueOnce({
      docs: [{ id: 'TOUR-2026-0101', data: () => realSessionData }],
    });

    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => realSessionData })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ date: '2026-10-05', startTime: '10:00', endTime: '12:00', maxSpots: 10, bookedCount: 0, status: 'open', joinedUserIds: [] }),
        }),
      update: vi.fn(),
      set: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed');

    // Cancelled through the real session doc — tourist marked Cancelled, no
    // "You are not joined to this tour".
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        cancelledUids: ['current-user'],
        tourists: [expect.objectContaining({ uid: 'current-user', status: 'Cancelled' })],
      })
    );
  });

  it('allows a checked-in tourist to cancel while the session is still pending', async () => {
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            id: 'set-setA-slotX',
            status: 'pending',
            guideId: 'guide-1',
            setId: 'setA',
            slotId: 'slotX',
            startTime: new Date('2026-09-04T20:30:00').toISOString(),
            touristUids: ['current-user'],
            checkedInUids: ['current-user'],
            cancelledUids: [],
            tourists: [
              { uid: 'current-user', name: 'Current', status: 'Checked-In' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            date: '2026-09-04',
            startTime: '20:30',
            maxSpots: 10,
            bookedCount: 3,
            status: 'open',
            joinedUserIds: ['current-user'],
          }),
        }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('set-setA-slotX', 'current-user', 'Plans changed');

    // Check-in only confirms attendance — cancellation stays available until
    // the guide starts the tour, and the cancel removes the tourist from
    // checkedInUids too.
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        checkedInUids: [],
        cancelledUids: ['current-user'],
        tourists: [
          expect.objectContaining({ uid: 'current-user', status: 'Cancelled', cancelReason: 'Plans changed' }),
        ],
      }),
    );
  });

  it('reopens a full slot when the cancelling tourist frees the last seat', async () => {
    getDocMock.mockResolvedValue({ exists: () => false });

    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          maxSpots: 2,
          bookedCount: 2,
          status: 'full',
          joinedUserIds: ['current-user', 'other-user'],
        }),
      }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed');

    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      {
        joinedUserIds: ['other-user'],
        bookedCount: 1,
        status: 'open',
      },
    );
  });

  it('frees the set-slot seat with rule-permitted keys when cancelling via the real session doc', async () => {
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            id: 'set-setA-slotX',
            status: 'pending',
            guideId: 'guide-1',
            setId: 'setA',
            slotId: 'slotX',
            startTime: new Date('2026-09-04T20:30:00').toISOString(),
            touristUids: ['current-user', 'other-user'],
            checkedInUids: [],
            tourists: [
              { uid: 'current-user', name: 'Current', status: 'Joined' },
              { uid: 'other-user', name: 'Other', status: 'Joined' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            date: '2026-09-04',
            startTime: '20:30',
            maxSpots: 10,
            bookedCount: 3,
            status: 'open',
            joinedUserIds: ['current-user', 'other-user'],
          }),
        }),
      update: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await cancelJoinedSession('set-setA-slotX', 'current-user', 'Plans changed');

    // Session doc update carries the cancel metadata (rules allow tourists to
    // flip their own roster entry to Cancelled on a pending session).
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        touristUids: ['current-user', 'other-user'],
        cancelledUids: ['current-user'],
        tourists: [
          expect.objectContaining({ uid: 'current-user', status: 'Cancelled', cancelReason: 'Plans changed' }),
          expect.objectContaining({ uid: 'other-user', status: 'Joined' }),
        ],
      })
    );
    // Slot seat-free is limited to the three keys the tourist slot rule allows.
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      {
        joinedUserIds: ['other-user'],
        bookedCount: 2,
        status: 'open',
      },
    );
  });
});

describe('join mirror: getOrCreateSessionForSessionSetSlot', () => {
  const slotFixture = {
    date: '2026-09-04',
    startTime: '10:00',
    endTime: '12:00',
    maxSpots: 10,
    bookedCount: 1,
    status: 'open',
    joinedUserIds: ['current-user'],
  };
  const setFixture = {
    status: 'published',
    guideId: 'guide-1',
    guideName: 'Guide One',
    destinationIds: ['dest-1'],
    destinationNames: ['Old Town'],
    tourTypeId: 'type-1',
    tourTypeName: 'Heritage',
  };
  // Sequential session doc returned by the counter transaction.
  const generatedId = 'Tour-2026-0000-0001';

  // Mock the counter transaction (used by generateSequentialTourId), then the
  // mirror transaction itself.
  const queueMirrorTransaction = (tx: Record<string, unknown>) => {
    runTransactionMock
      .mockImplementationOnce(async (_db: unknown, cb: (t: any) => Promise<unknown>) => {
        const counter = {
          get: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
          set: vi.fn(),
        };
        return cb(counter);
      })
      .mockImplementationOnce(async (_db: unknown, cb: (t: any) => Promise<unknown>) => cb(tx as any));
  };

  it('rejoins a deterministic session after a cancel by APPENDING a fresh registration', async () => {
    // Pre-probe reads: slot, then the deterministic cancelled doc.
    getDocMock
      .mockResolvedValueOnce({ exists: () => true, data: () => slotFixture })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: 'set-setA-slotX',
          setId: 'setA',
          slotId: 'slotX',
          guideId: 'guide-1',
          status: 'pending',
          touristUids: ['current-user'],
          cancelledUids: ['current-user'],
          checkedInUids: [],
          tourists: [{
            uid: 'current-user',
            name: 'Old Registration',
            status: 'Cancelled',
            cancelReason: 'Plans changed',
          }],
        }),
      });

    const updates: Array<Record<string, unknown>> = [];
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => setFixture })
        .mockResolvedValueOnce({ exists: () => true, data: () => slotFixture })
        .mockResolvedValueOnce({ exists: () => false, data: () => ({}) })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            id: 'set-setA-slotX',
            setId: 'setA',
            slotId: 'slotX',
            guideId: 'guide-1',
            status: 'pending',
            touristUids: ['current-user'],
            cancelledUids: ['current-user'],
            checkedInUids: [],
            tourists: [{
              uid: 'current-user',
              name: 'Old Registration',
              status: 'Cancelled',
              cancelReason: 'Plans changed',
            }],
          }),
        }),
      update: vi.fn((_ref: unknown, payload: Record<string, unknown>) => { updates.push(payload); }),
      set: vi.fn(),
    };
    queueMirrorTransaction(transaction);

    const { getOrCreateSessionForSessionSetSlot } = await import('./sessionService');
    const session = await getOrCreateSessionForSessionSetSlot({
      setId: 'setA',
      slotId: 'slotX',
      initialTourist: {
        uid: 'current-user',
        name: 'Fresh Registration',
        email: 'fresh@example.com',
        joinedAt: '2026-09-04T09:00:00.000Z',
      },
    });

    expect(session.id).toBe('set-setA-slotX');

    // The session update must GROW the roster (cancelled entry kept + new
    // Joined entry appended) and clear the caller from cancelledUids — the
    // exact shape the re-join rules accept. The old "filter + re-add" kept
    // the sizes unchanged and was rejected with "Missing or insufficient
    // permissions", leaving the join stuck on a slot-only reservation.
    const sessionUpdate = updates[0] || {};
    const nextRoster = Array.isArray(sessionUpdate.tourists)
      ? (sessionUpdate.tourists as Array<Record<string, unknown>>)
      : [];
    expect(nextRoster).toHaveLength(2);
    expect(nextRoster[0]).toMatchObject({ uid: 'current-user', status: 'Cancelled' });
    expect(nextRoster[1]).toMatchObject({
      uid: 'current-user',
      name: 'Fresh Registration',
      status: 'Joined',
    });
    expect(sessionUpdate.touristUids).toEqual(['current-user']);
    expect(sessionUpdate.cancelledUids).toEqual([]);
    // The slot is linked to the reused deterministic session so QR scans and
    // later lookups resolve to the same doc.
    expect(updates[1]).toEqual({ sessionId: 'set-setA-slotX' });
    // No phantom create — the rejoin updated the existing deterministic doc.
    expect(transaction.set).not.toHaveBeenCalled();
  });

  it('creates a fresh sequential session when the deterministic doc is unreadable', async () => {
    // Pre-probe reads: slot readable, deterministic legacy doc DENIED. An
    // unreadable read inside a transaction would abort it wholesale, so this
    // is the exact state that used to surface as "Missing or insufficient
    // permissions" in joinTour's mirror sync.
    getDocMock
      .mockResolvedValueOnce({ exists: () => true, data: () => slotFixture })
      .mockRejectedValueOnce(new Error('Missing or insufficient permissions.'));

    let setPayload: Record<string, unknown> | null = null;
    let slotLink: Record<string, unknown> | null = null;
    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => setFixture })
        .mockResolvedValueOnce({ exists: () => true, data: () => slotFixture })
        .mockResolvedValueOnce({ exists: () => false, data: () => ({}) }),
      update: vi.fn((_ref: unknown, payload: Record<string, unknown>) => { slotLink = payload; }),
      set: vi.fn((_ref: unknown, payload: Record<string, unknown>) => { setPayload = payload; }),
    };
    queueMirrorTransaction(transaction);

    const { getOrCreateSessionForSessionSetSlot } = await import('./sessionService');
    const session = await getOrCreateSessionForSessionSetSlot({
      setId: 'setA',
      slotId: 'slotX',
      initialTourist: {
        uid: 'current-user',
        name: 'Current User',
        email: 'c@example.com',
        joinedAt: '2026-09-04T09:00:00.000Z',
      },
    });

    expect(session.id).toBe(generatedId);
    expect(setPayload).toMatchObject({
      tourists: [expect.objectContaining({ uid: 'current-user', status: 'Joined' })],
      touristUids: ['current-user'],
    });
    expect(slotLink).toEqual({ sessionId: generatedId });
  });
});

describe('tolerant cancellation of stale rows', () => {
  it('does not throw when the set-slot seat was already freed by a previous cancel', async () => {
    // A stale "Reserved" history row whose seat is already gone (previous
    // cancel freed it while an older build kept the row) must cancel as a
    // no-op instead of failing with "You are not joined to this tour.".
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })                       // deterministic set-setA-slotX
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ status: 'open', joinedUserIds: [], sessionId: '' }),  // slot
      })
      .mockResolvedValue({ exists: () => false });                          // profile + recursion reads

    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({ status: 'open', joinedUserIds: [], maxSpots: 10, bookedCount: 0 }),
      }),
      update: vi.fn(),
      set: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await expect(
      cancelJoinedSession('slot-set:setA:slotX', 'current-user', 'Plans changed')
    ).resolves.toBeUndefined();
    // Nothing was written — the reservation simply does not exist anymore.
    expect(transaction.update).not.toHaveBeenCalled();
    expect(transaction.set).not.toHaveBeenCalled();
  });

  it('records the cancellation when the user is only in touristUids (no roster entry)', async () => {
    const sessionDoc = {
      id: 'TOUR-2026-0202',
      status: 'pending',
      guideId: 'guide-1',
      setId: 'setA',
      slotId: 'slotX',
      startTime: new Date('2026-10-05T02:00:00').toISOString(),
      touristUids: ['current-user'],
      tourists: [],
      checkedInUids: [],
      cancelledUids: [],
    };

    const transaction = {
      get: vi.fn()
        .mockResolvedValueOnce({ exists: () => true, data: () => sessionDoc })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ date: '2026-10-05', startTime: '10:00', endTime: '12:00', maxSpots: 10, bookedCount: 1, status: 'open', joinedUserIds: ['current-user'] }),
        }),
      update: vi.fn(),
      set: vi.fn(),
    };
    runTransactionMock.mockImplementation(async (_db: unknown, callback: (tx: typeof transaction) => Promise<void>) => callback(transaction));

    const { cancelJoinedSession } = await import('./sessionService');
    await expect(
      cancelJoinedSession('TOUR-2026-0202', 'current-user', 'Plans changed')
    ).resolves.toBeUndefined();

    // Metadata-only cancellation: cancelledUids recorded, roster untouched,
    // and the linked slot seat freed.
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        touristUids: ['current-user'],
        cancelledUids: ['current-user'],
        tourists: [],
      })
    );
    expect(transaction.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        joinedUserIds: [],
        bookedCount: 0,
      })
    );
  });
});
