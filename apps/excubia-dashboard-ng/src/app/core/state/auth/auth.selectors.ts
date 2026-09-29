import { createSelector } from '@ngrx/store';
import { authFeature } from './auth.reducer';
import type { Role } from '@core/models/role.model';

const { selectUser, selectLoading, selectInitializing, selectFailure } = authFeature;

export const selectAuthUser = selectUser;
export const selectAuthLoading = selectLoading;
export const selectAuthInitializing = selectInitializing;
export const selectAuthFailure = selectFailure;

/** Etat derive : calcule, jamais stocke. */
export const selectIsAuthenticated = createSelector(selectUser, (user) => user !== null);

export const selectCurrentRole = createSelector(selectUser, (user): Role | null => user?.role ?? null);

export const selectIsSuperAdmin = createSelector(selectCurrentRole, (role) => role === 'SUPER_ADMIN');

/**
 * Societe a laquelle l'utilisateur est rattache. Null pour un SUPER_ADMIN, qui
 * n'appartient a aucune — c'est ce qui distingue "ma societe" de "la societe
 * que je pilote" (cf. le slice tenant).
 */
export const selectOwnCompany = createSelector(selectUser, (user) => user?.company ?? null);

const NO_PERMISSIONS: readonly string[] = [];

/** Permissions accordees par le serveur ; liste vide hors session. */
export const selectPermissions = createSelector(selectUser, (user) => user?.permissions ?? NO_PERMISSIONS);
