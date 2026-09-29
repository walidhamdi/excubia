import { describe, expect, it } from 'vitest';
import { formatCountdown, lockoutSeconds, loginFailureMessage } from './lockout';

describe('lockoutSeconds', () => {
  it('ignore tout echec autre que 429', () => {
    expect(lockoutSeconds(null)).toBeNull();
    expect(lockoutSeconds({ status: 401, message: 'x' })).toBeNull();
  });

  it('prefere un champ retryAfter explicite', () => {
    expect(lockoutSeconds({ status: 429, message: 'x', retryAfter: 12.2 } as never)).toBe(13);
  });

  it('lit la duree dans le message serveur', () => {
    expect(lockoutSeconds({ status: 429, message: 'Trop de tentatives. Reessayez dans 42 seconde(s).' })).toBe(42);
  });

  it('retombe sur une minute quand la duree est illisible', () => {
    expect(lockoutSeconds({ status: 429, message: 'Trop de tentatives.' })).toBe(60);
  });
});

describe('loginFailureMessage', () => {
  it('traduit le 401 de connexion en identifiants refuses, pas en session expiree', () => {
    expect(loginFailureMessage({ status: 401, message: 'Session expiree' })).toContain('Identifiants refusés');
  });

  it('garde le message serveur sinon', () => {
    expect(loginFailureMessage({ status: 400, message: 'Email invalide' })).toBe('Email invalide');
  });
});

describe('formatCountdown', () => {
  it('formate secondes et minutes', () => {
    expect(formatCountdown(42)).toBe('42 s');
    expect(formatCountdown(65)).toBe('1 min 05 s');
    expect(formatCountdown(-3)).toBe('0 s');
  });
});
