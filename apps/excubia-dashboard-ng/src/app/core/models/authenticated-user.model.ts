import type { CompanyRef } from './company-ref.model';
import type { Role } from './role.model';

/**
 * L'utilisateur connecte, tel que le domaine le manipule.
 *
 * Invariant impose par le serveur : `company` est null si et seulement si le
 * role est SUPER_ADMIN. Tout autre role est rattache a exactement une societe.
 */
export interface AuthenticatedUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /**
   * Role historique. Ne sert plus qu'a l'isolation des donnees (SUPER_ADMIN ou
   * non) : toute decision d'affichage passe par `permissions`.
   */
  readonly role: Role;
  readonly company: CompanyRef | null;
  readonly roleId: string | null;
  /** Libelle du role dynamique (ex. "Chef d'equipe"), a afficher tel quel. */
  readonly roleName: string | null;
  /**
   * Permissions accordees par le serveur. Chaines brutes et non `Permission` :
   * une cle recente, inconnue de ce client, ne doit pas faire echouer le
   * mapping — elle reste simplement inutilisee.
   */
  readonly permissions: readonly string[];
}
