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
  readonly role: Role;
  readonly company: CompanyRef | null;
}
