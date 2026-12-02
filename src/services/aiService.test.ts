import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../firebase', () => ({ firestore: { type: 'fake-firestore' } }));
vi.mock('./groqClient', () => ({ callGroqChat: vi.fn() }));

import { parseRouteIntent, rankDestinations, parseItineraryResponse, askAIGuide } from './aiService';
import { Destination } from '../types';
import { callGroqChat } from './groqClient';

function makeDest(overrides: Partial<Destination> & { id: string }): Destination {
  return {
    name: '',
    imageUrl: '',
    image: '',
    desc: '',
    address: '',
    rating: 0,
    ...overrides,
  } as Destination;
}

describe('parseRouteIntent', () => {
  const destinations = [
    makeDest({ id: 'd1', name: 'Pasig Cathedral' }),
    makeDest({ id: 'd2', name: 'Plaza Rizal' }),
    makeDest({ id: 'd3', name: 'Rainforest Adventure Park' }),
  ];

  it('returns null for empty message', () => {
    expect(parseRouteIntent('', destinations)).toBeNull();
  });

  it('detects a destination mention', () => {
    const result = parseRouteIntent('How do I get to Pasig Cathedral?', destinations);
    expect(result).toEqual({ destinationId: 'd1' });
  });

  it('detects from-to pattern', () => {
    const result = parseRouteIntent('from Plaza Rizal to Rainforest Adventure Park', destinations);
    expect(result).toEqual({ originId: 'd2', destinationId: 'd3' });
  });

  it('returns null when no destination matches', () => {
    expect(parseRouteIntent('tell me a joke', destinations)).toBeNull();
  });

  it('matches longest name first', () => {
    const dests = [
      makeDest({ id: 'a', name: 'Park' }),
      makeDest({ id: 'b', name: 'Rainforest Adventure Park' }),
    ];
    const result = parseRouteIntent('How to get to Rainforest Adventure Park', dests);
    expect(result?.destinationId).toBe('b');
  });
});

describe('rankDestinations', () => {
  it('filters out draft destinations', () => {
    const dests = [
      makeDest({ id: 'a', name: 'Open Spot' }),
      { ...makeDest({ id: 'b', name: 'Draft' }), status: 'draft' } as any,
    ];
    const ranked = rankDestinations(dests);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].dest.id).toBe('a');
  });

  it('filters out temporarily closed destinations', () => {
    const dests = [
      makeDest({ id: 'a', name: 'Open' }),
      { ...makeDest({ id: 'b', name: 'Closed' }), status: 'Temporarily Closed' } as any,
    ];
    const ranked = rankDestinations(dests);
    expect(ranked).toHaveLength(1);
  });

  it('gives higher score to higher-rated destinations', () => {
    const dests = [
      makeDest({ id: 'low', name: 'Low', rating: 2 }),
      makeDest({ id: 'high', name: 'High', rating: 5 }),
    ];
    const ranked = rankDestinations(dests);
    expect(ranked[0].dest.id).toBe('high');
  });

  it('caps results at 25 (MAX_CATALOG_ITEMS)', () => {
    const dests = Array.from({ length: 30 }, (_, i) =>
      makeDest({ id: `d${i}`, name: `Dest ${i}`, rating: i % 5 })
    );
    const ranked = rankDestinations(dests);
    expect(ranked.length).toBeLessThanOrEqual(25);
  });

  it('applies proximity boost when coords are provided', () => {
    const near = makeDest({ id: 'near', name: 'Near', rating: 3, location: { lat: 14.58, lng: 121.09 } });
    const far = makeDest({ id: 'far', name: 'Far', rating: 3, location: { lat: 14.70, lng: 121.20 } });
    const ranked = rankDestinations([far, near], { latitude: 14.58, longitude: 121.09 });
    expect(ranked[0].dest.id).toBe('near');
  });
});

describe('askAIGuide', () => {
  it('truncates oversized Groq messages before sending them', async () => {
    const mockedCall = vi.mocked(callGroqChat);
    mockedCall.mockResolvedValue({ data: { reply: '{"reply":"ok"}' } } as any);

    await askAIGuide({
      uid: 'user-1',
      message: 'Tell me about Pasig',
      history: [{ role: 'user', text: 'x'.repeat(8000) }],
      destinations: [makeDest({ id: 'd1', name: 'Pasig Museum', rating: 5, description: 'Museum' })],
      coords: null,
    });

    const payload = mockedCall.mock.calls[0]?.[0] as any;
    expect(payload).toBeTruthy();
    expect(payload.messages.every((msg: any) => msg.content.length <= 5000)).toBe(true);
    expect(payload.messages[1].content.length).toBeLessThan(8000);
  });
});

describe('parseItineraryResponse', () => {
  it('returns empty array for null/undefined/empty', () => {
    expect(parseItineraryResponse(null)).toEqual([]);
    expect(parseItineraryResponse(undefined)).toEqual([]);
    expect(parseItineraryResponse('')).toEqual([]);
  });

  it('parses a valid JSON array of days', () => {
    const input = JSON.stringify([
      {
        day: 1,
        theme: 'Morning Exploration',
        slots: [
          { time: '9:00 AM', activity: 'Visit the park' },
          { time: '11:00 AM', activity: 'Grab lunch' },
        ],
      },
    ]);
    const result = parseItineraryResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].theme).toBe('Morning Exploration');
    expect(result[0].slots).toHaveLength(2);
    expect(result[0].slots[0].time).toBe('9:00 AM');
  });

  it('handles wrapped { reply: "..." } format', () => {
    const inner = [{ day: 1, theme: 'Test', slots: [{ time: '10:00 AM', activity: 'Do stuff' }] }];
    const wrapped = JSON.stringify({ reply: JSON.stringify(inner) });
    const result = parseItineraryResponse(wrapped);
    expect(result).toHaveLength(1);
    expect(result[0].theme).toBe('Test');
  });

  it('handles activities array instead of slots', () => {
    const input = JSON.stringify([
      { day: 1, theme: 'Day One', activities: [{ time: '8:00 AM', description: 'Start early' }] },
    ]);
    const result = parseItineraryResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].slots[0].activity).toBe('Start early');
  });

  it('filters out empty slots', () => {
    const input = JSON.stringify([
      { day: 1, theme: 'Day', slots: [{ time: '9:00 AM', activity: '' }, { time: '10:00 AM', activity: 'Something' }] },
    ]);
    const result = parseItineraryResponse(input);
    expect(result[0].slots).toHaveLength(1);
  });

  it('filters out days with no valid slots', () => {
    const input = JSON.stringify([
      { day: 1, theme: 'Empty', slots: [{ time: '9:00 AM', activity: '  ' }] },
      { day: 2, theme: 'Full', slots: [{ time: '10:00 AM', activity: 'Real activity' }] },
    ]);
    const result = parseItineraryResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].theme).toBe('Full');
  });

  it('strips markdown code fences', () => {
    const input = '```json\n' + JSON.stringify([{ day: 1, theme: 'Fenced', slots: [{ time: '9 AM', activity: 'Go' }] }]) + '\n```';
    const result = parseItineraryResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].theme).toBe('Fenced');
  });

  it('handles string slots gracefully', () => {
    const input = JSON.stringify([{ day: 1, theme: 'Day', slots: ['Visit the museum', 'Have lunch'] }]);
    const result = parseItineraryResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].slots[0].activity).toBe('Visit the museum');
  });
});
