import { describe, expect, it } from 'vitest';
import {
  selectActiveCompanyId,
  selectRequiresCompanySelection,
  selectTargetCompanyId,
} from './tenant.selectors';

/**
 * Ces selecteurs decident ce qui part en `?companyId=` et ou atterrit une
 * creation. Une erreur ici ferait franchir la frontiere du tenant a une
 * requete — c'est la logique la plus critique du front, et elle est pure, donc
 * testable sans aucune infrastructure.
 */
describe('selecteurs tenant', () => {
  const companyA = { id: 'company-a', name: 'Usine A', slug: 'usine-a' };

  describe('selectActiveCompanyId — filtre de lecture', () => {
    it('renvoie la societe choisie pour un SUPER_ADMIN', () => {
      expect(selectActiveCompanyId.projector(true, 'company-b')).toBe('company-b');
    });

    it('renvoie null pour un SUPER_ADMIN sans selection (toutes societes)', () => {
      expect(selectActiveCompanyId.projector(true, null)).toBeNull();
    });

    it("n'envoie JAMAIS de companyId pour un role non super-admin", () => {
      // Le serveur scope deja ces requetes ; transmettre le parametre
      // reviendrait a demander l'acces a une autre societe (403).
      expect(selectActiveCompanyId.projector(false, 'company-b')).toBeNull();
    });
  });

  describe('selectTargetCompanyId — cible de creation', () => {
    it('utilise la societe pilotee pour un SUPER_ADMIN', () => {
      expect(selectTargetCompanyId.projector(true, 'company-b', null)).toBe('company-b');
    });

    it('renvoie null pour un SUPER_ADMIN sans selection (le serveur refusera en 400)', () => {
      expect(selectTargetCompanyId.projector(true, null, null)).toBeNull();
    });

    it("utilise la societe d'appartenance pour un CLIENT_ADMIN", () => {
      expect(selectTargetCompanyId.projector(false, null, companyA)).toBe('company-a');
    });

    it("ignore une selection residuelle pour un role non super-admin", () => {
      // Garde-fou : une selection laissee par un super-admin sur le meme
      // navigateur ne doit pas detourner la creation d'un CLIENT_ADMIN.
      expect(selectTargetCompanyId.projector(false, 'company-b', companyA)).toBe('company-a');
    });
  });

  describe('selectRequiresCompanySelection', () => {
    it('exige un choix du SUPER_ADMIN qui n a rien selectionne', () => {
      expect(selectRequiresCompanySelection.projector(true, null)).toBe(true);
    });

    it("n'exige rien une fois la societe choisie", () => {
      expect(selectRequiresCompanySelection.projector(true, 'company-a')).toBe(false);
    });

    it("n'exige rien d'un CLIENT_ADMIN, verrouille sur sa societe", () => {
      expect(selectRequiresCompanySelection.projector(false, null)).toBe(false);
    });
  });
});
