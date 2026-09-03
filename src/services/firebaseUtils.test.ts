import { describe, expect, it } from 'vitest';

import { isPermissionDeniedError, getErrorMessage } from './firebaseUtils';

describe('isPermissionDeniedError', () => {
  it('returns false for null/undefined', () => {
    expect(isPermissionDeniedError(null)).toBe(false);
    expect(isPermissionDeniedError(undefined)).toBe(false);
  });

  it('returns false for unrelated errors', () => {
    expect(isPermissionDeniedError(new Error('network timeout'))).toBe(false);
    expect(isPermissionDeniedError('something else')).toBe(false);
  });

  it('detects permission-denied error code', () => {
    const error = { code: 'permission-denied', message: 'some message' };
    expect(isPermissionDeniedError(error)).toBe(true);
  });

  it('detects permission denied in message', () => {
    expect(isPermissionDeniedError(new Error('Permission denied'))).toBe(true);
  });

  it('detects missing or insufficient permissions', () => {
    expect(isPermissionDeniedError(new Error('Missing or insufficient permissions.'))).toBe(true);
  });

  it('detects insufficient permissions', () => {
    expect(isPermissionDeniedError(new Error('insufficient permissions'))).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isPermissionDeniedError({ code: 'PERMISSION-DENIED', message: '' })).toBe(true);
    expect(isPermissionDeniedError(new Error('PERMISSION DENIED'))).toBe(true);
  });
});

describe('getErrorMessage', () => {
  it('extracts message from Error objects', () => {
    expect(getErrorMessage(new Error('test error'))).toBe('test error');
  });

  it('returns string errors directly', () => {
    expect(getErrorMessage('string error')).toBe('string error');
  });

  it('JSON-stringifies unknown objects', () => {
    const obj = { code: 42, detail: 'oops' };
    expect(getErrorMessage(obj)).toBe(JSON.stringify(obj));
  });

  it('handles null gracefully', () => {
    expect(getErrorMessage(null)).toBe('null');
  });

  it('handles undefined gracefully', () => {
    expect(getErrorMessage(undefined)).toBe('undefined');
  });
});
