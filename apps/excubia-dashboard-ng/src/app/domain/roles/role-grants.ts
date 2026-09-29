import type { AccessRole, PermissionCatalogue, PermissionDef } from './role.model';

/**
 * REGLE ANTI-ESCALADE, miroir de `RolesService.assertMayGrant` cote serveur.
 *
 * On n'accorde que ce qu'on detient soi-meme, et jamais une permission de
 * portee `platform` sur un role de societe. Le serveur reste seul juge (403) ;
 * ce miroir sert a ne jamais proposer une case qui ferait echouer
 * l'enregistrement.
 */
export type GrantBlocker = 'platform' | 'not-held' | 'unknown';

export const grantBlocker = (
  key: string,
  catalogue: PermissionCatalogue,
  held: ReadonlySet<string>,
): GrantBlocker | null => {
  const def = catalogue.byKey.get(key);
  if (!def) return 'unknown';
  if (def.scope === 'platform') return 'platform';
  if (!held.has(key)) return 'not-held';
  return null;
};

export const isGrantable = (def: PermissionDef, held: ReadonlySet<string>): boolean =>
  def.scope !== 'platform' && held.has(def.key);

export interface GrantSplit {
  /** Permissions que l'acteur peut effectivement enregistrer. */
  readonly kept: readonly string[];
  /** Permissions retirees, avec la raison — a montrer AVANT l'enregistrement. */
  readonly dropped: readonly { readonly key: string; readonly reason: GrantBlocker }[];
}

/**
 * Separe ce qui peut etre enregistre de ce qui serait refuse.
 *
 * Cas concret : dupliquer « Admin usine » quand on n'en porte qu'une partie,
 * ou modifier un role personnalise qu'un autre administrateur a dote de droits
 * qu'on n'a pas. Le serveur refuserait la liste ENTIERE ; on retire les
 * permissions fautives et on le dit.
 */
export const splitGrantable = (
  permissions: readonly string[],
  catalogue: PermissionCatalogue,
  held: ReadonlySet<string>,
): GrantSplit => {
  const kept: string[] = [];
  const dropped: { key: string; reason: GrantBlocker }[] = [];
  for (const key of new Set(permissions)) {
    const reason = grantBlocker(key, catalogue, held);
    if (reason) dropped.push({ key, reason });
    else kept.push(key);
  }
  return { kept, dropped };
};

/** Coche / decoche un groupe entier, en ne touchant QUE les cases attribuables. */
export const toggleGroup = (
  selected: readonly string[],
  items: readonly PermissionDef[],
  held: ReadonlySet<string>,
  on: boolean,
): string[] => {
  const next = new Set(selected);
  for (const item of items) {
    if (!isGrantable(item, held)) continue;
    if (on) next.add(item.key);
    else next.delete(item.key);
  }
  return [...next];
};

/** Resume lisible d'un role : nombre de droits et domaines couverts. */
export const summarizeRole = (
  role: AccessRole,
  catalogue: PermissionCatalogue,
): { readonly count: number; readonly areas: readonly string[]; readonly contested: number } => {
  const areas = new Set<string>();
  let contested = 0;
  for (const key of role.permissions) {
    const def = catalogue.byKey.get(key);
    if (!def) continue;
    areas.add(catalogue.resourceLabels[def.resource] ?? def.resource);
    if (def.contested) contested++;
  }
  return { count: role.permissions.length, areas: [...areas], contested };
};
