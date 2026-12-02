import { describe, expect, it } from 'vitest';
import App from './App';

describe('App smoke test', () => {
  it('imports the app without crashing', () => {
    expect(App).toBeTruthy();
  });
});
