import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ firestore: { type: 'fake-firestore' } }));

import { getWeatherEmoji, describeWeatherForPrompt, CurrentWeather } from './weatherService';

describe('getWeatherEmoji', () => {
  it('returns sun for clear sky (0)', () => {
    expect(getWeatherEmoji(0)).toBe('☀️');
  });

  it('returns partly cloudy for codes 1-2', () => {
    expect(getWeatherEmoji(1)).toBe('🌤️');
    expect(getWeatherEmoji(2)).toBe('🌤️');
  });

  it('returns cloudy for overcast (3)', () => {
    expect(getWeatherEmoji(3)).toBe('☁️');
  });

  it('returns fog for foggy codes', () => {
    expect(getWeatherEmoji(45)).toBe('🌫️');
    expect(getWeatherEmoji(48)).toBe('🌫️');
  });

  it('returns rain emoji for rain codes', () => {
    expect(getWeatherEmoji(61)).toBe('🌧️');
    expect(getWeatherEmoji(63)).toBe('🌧️');
    expect(getWeatherEmoji(65)).toBe('🌧️');
  });

  it('returns storm for thunderstorm codes', () => {
    expect(getWeatherEmoji(95)).toBe('⛈️');
    expect(getWeatherEmoji(96)).toBe('⛈️');
    expect(getWeatherEmoji(99)).toBe('⛈️');
  });

  it('returns snow for snow codes', () => {
    expect(getWeatherEmoji(71)).toBe('🌨️');
    expect(getWeatherEmoji(75)).toBe('🌨️');
  });
});

describe('describeWeatherForPrompt', () => {
  const baseWeather: CurrentWeather = {
    temperatureC: 31,
    feelsLikeC: 35,
    humidityPct: 72,
    windKph: 9,
    isRainingOrStorming: false,
    willRainSoon: false,
    condition: 'Partly cloudy',
    weatherCode: 2,
    fetchedAt: Date.now(),
  };

  it('formats a complete weather description', () => {
    const result = describeWeatherForPrompt(baseWeather);
    expect(result).toContain('31°C');
    expect(result).toContain('feels like 35°C');
    expect(result).toContain('Partly cloudy');
    expect(result).toContain('72% humidity');
    expect(result).toContain('9 km/h');
    expect(result).toContain('NOT raining');
  });

  it('uses custom place name', () => {
    const result = describeWeatherForPrompt(baseWeather, 'Manila');
    expect(result).toContain('Manila');
  });

  it('defaults place name to Pasig City', () => {
    const result = describeWeatherForPrompt(baseWeather);
    expect(result).toContain('Pasig City');
  });

  it('indicates current rain', () => {
    const raining = { ...baseWeather, isRainingOrStorming: true };
    const result = describeWeatherForPrompt(raining);
    expect(result).toContain('currently raining');
  });

  it('warns about upcoming rain', () => {
    const soon = { ...baseWeather, willRainSoon: true };
    const result = describeWeatherForPrompt(soon);
    expect(result).toContain('rain is likely');
    expect(result).toContain('umbrella');
  });
});
