import { describe, expect, it } from 'vitest';
import { authFeature } from './auth.reducer';
import { authActions } from './auth.actions';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';

const reducer = authFeature.reducer;

const clientAdmin: AuthenticatedUser = {
  id: 'u1',
  name: 'Admin Usine',
  email: 'admin@excubia.local',
  role: 'CLIENT_ADMIN',
  company: { id: 'company-a', name: 'Usine A', slug: 'usine-a' },
  roleId: 'role-client-admin',
  roleName: 'Administrateur client',
  permissions: ['machine:read', 'zone:read'],
};

describe('authFeature reducer', () => {
  const initial = reducer(undefined, { type: '@@init' });

  it("demarre en initialisation : on ignore encore si un jeton existant vaut quelque chose", () => {
    // Les guards attendent la fin de cette phase avant de trancher ; sans elle,
    // un rafraichissement de page ejecterait un utilisateur pourtant connecte.
    expect(initial.initializing).toBe(true);
    expect(initial.user).toBeNull();
  });

  it('efface l echec precedent a la nouvelle soumission', () => {
    const failed = reducer(initial, authActions.loginFailed({ failure: { status: 401, message: 'nope' } }));
    const resubmitted = reducer(failed, authActions.loginSubmitted({ email: 'a@b.local', password: 'x' }));
    expect(resubmitted.failure).toBeNull();
    expect(resubmitted.loading).toBe(true);
  });

  it('sort de l initialisation a la connexion reussie', () => {
    const state = reducer(initial, authActions.loginSucceeded({ user: clientAdmin }));
    expect(state.user).toEqual(clientAdmin);
    expect(state.initializing).toBe(false);
    expect(state.loading).toBe(false);
  });

  it('purge integralement l utilisateur en fin de session', () => {
    const authenticated = reducer(initial, authActions.sessionRestored({ user: clientAdmin }));
    const ended = reducer(authenticated, authActions.sessionEnded());
    expect(ended.user).toBeNull();
    // Mais l'initialisation reste terminee : on SAIT qu'il n'y a pas de
    // session, ce qui n'est pas la meme chose que de l'ignorer.
    expect(ended.initializing).toBe(false);
  });

  it('ne stocke aucun etat derive — isAuthenticated se calcule', () => {
    // Le state ne porte que `user` ; toute duplication booleenne pourrait le
    // contredire.
    expect(Object.keys(initial).sort()).toEqual(['failure', 'initializing', 'loading', 'user']);
  });
});
