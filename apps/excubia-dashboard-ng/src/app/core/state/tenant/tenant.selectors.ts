import { createSelector } from '@ngrx/store';
import { selectIsSuperAdmin, selectOwnCompany } from '@core/state/auth/auth.selectors';
import { tenantFeature } from './tenant.reducer';

export const selectSelectableCompanies = tenantFeature.selectSelectableCompanies;

/**
 * Societe a transmettre en `?companyId=`.
 *
 * Uniquement pour un SUPER_ADMIN : pour tout autre role le serveur scope deja
 * la requete, et transmettre le parametre reviendrait a demander l'acces a une
 * autre societe — ce qu'il refuse en 403. La regle vit ici, et nulle part
 * ailleurs.
 */
export const selectActiveCompanyId = createSelector(
  selectIsSuperAdmin,
  tenantFeature.selectActiveCompanyId,
  (isSuperAdmin, activeCompanyId) => (isSuperAdmin ? activeCompanyId : null),
);

/**
 * Societe dans laquelle une CREATION doit atterrir.
 *
 * Un SUPER_ADMIN doit avoir designe une cible (le serveur refuse sinon en
 * 400) ; les autres roles ecrivent implicitement dans la leur.
 */
export const selectTargetCompanyId = createSelector(
  selectIsSuperAdmin,
  tenantFeature.selectActiveCompanyId,
  selectOwnCompany,
  (isSuperAdmin, activeCompanyId, ownCompany) =>
    isSuperAdmin ? activeCompanyId : (ownCompany?.id ?? null),
);

/** Vrai quand un SUPER_ADMIN n'a pas encore choisi de societe a piloter. */
export const selectRequiresCompanySelection = createSelector(
  selectIsSuperAdmin,
  tenantFeature.selectActiveCompanyId,
  (isSuperAdmin, activeCompanyId) => isSuperAdmin && activeCompanyId === null,
);

/** Libelle de la societe active, pour l'affichage. */
export const selectActiveCompanyName = createSelector(
  selectActiveCompanyId,
  selectSelectableCompanies,
  selectOwnCompany,
  (activeId, companies, ownCompany) =>
    activeId ? (companies.find((c) => c.id === activeId)?.name ?? null) : (ownCompany?.name ?? null),
);
