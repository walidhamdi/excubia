import { describe, expect, it } from 'vitest';
import { redactSecrets } from './devtools';

describe('redactSecrets', () => {
  it('masque mots de passe et jetons, a toute profondeur, sans toucher au reste', () => {
    const action = {
      type: '[Auth] Login Submitted',
      email: 'a@b.local',
      password: 'hunter2',
      nested: [{ refreshToken: 'rt', label: 'ok' }],
    };
    expect(redactSecrets(action)).toEqual({
      type: '[Auth] Login Submitted',
      email: 'a@b.local',
      password: '[masqué]',
      nested: [{ refreshToken: '[masqué]', label: 'ok' }],
    });
  });
});
