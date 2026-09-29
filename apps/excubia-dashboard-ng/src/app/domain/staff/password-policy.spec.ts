import { describe, expect, it } from 'vitest';
import { passwordPolicyError } from './password-policy';

describe('passwordPolicyError — miroir de la politique serveur', () => {
  it('refuse un mot de passe vide', () => {
    expect(passwordPolicyError('')).toContain('requis');
  });

  it('refuse moins de 12 caracteres, en disant combien ont ete saisis', () => {
    expect(passwordPolicyError('abcdefghijk')).toContain('11 saisis');
  });

  it('refuse un mot de passe long mais repetitif (< 4 caracteres differents)', () => {
    expect(passwordPolicyError('abcabcabcabc')).toContain('répétitif');
  });

  it('accepte 12 caracteres dont 4 differents', () => {
    expect(passwordPolicyError('abcdabcdabcd')).toBeNull();
  });
});
