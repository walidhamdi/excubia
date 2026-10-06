/**
 * Objets de base que `schema.prisma` ne sait PAS exprimer.
 *
 * Ils n'existent que dans le SQL d'une migration écrite à la main. Ce sont des
 * garanties d'intégrité (unicité d'un épisode ouvert, durée jamais négative,
 * snapshot immuable) : les perdre ne casse rien de visible, les totaux restent
 * plausibles — juste faux.
 *
 * Le garde-fou (`unmanaged-db-objects.spec.ts`, donc `npm test` et la CI)
 * vérifie sur TOUTES les migrations que :
 *   1. chaque objet est bien créé par la migration indiquée ;
 *   2. aucune migration ne le supprime.
 *
 * Constat du 2026-09-26 (EXCUBIA-48), avec Prisma 6.19.2 : `prisma migrate dev`
 * ne propose PLUS de DROP pour ces objets (vérifié : diff migrations→schéma
 * vide, et une migration générée après modification du schéma ne contient que
 * le changement voulu). Les avertissements « retirer le DROP à la main » des
 * migrations d'août datent d'une version antérieure. Le garde-fou reste : une
 * montée de version de Prisma, ou une migration écrite à la main, peut les
 * réintroduire.
 *
 * Suppression VOULUE d'un objet : ajouter dans la migration concernée la ligne
 *   -- unmanaged-drop-ok: <nom>
 * puis retirer l'objet de cette liste.
 *
 * Règle associée : migrations uniquement, jamais `prisma db push` — il
 * contourne le SQL des migrations et livre une base sans ces objets.
 */
export type UnmanagedObjectKind =
  | 'INDEX'
  | 'CONSTRAINT'
  | 'TRIGGER'
  | 'FUNCTION';

export interface UnmanagedDbObject {
  readonly name: string;
  readonly kind: UnmanagedObjectKind;
  /** Dossier de la migration qui le crée. */
  readonly createdIn: string;
  readonly why: string;
}

export const UNMANAGED_DB_OBJECTS: readonly UnmanagedDbObject[] = [
  {
    name: 'ValidationRequest_open_episode_key',
    kind: 'INDEX',
    createdIn: '20260805090000_validation_requests',
    why: 'index unique PARTIEL : une seule demande PENDING ouverte par (machine, métrique)',
  },
  {
    name: 'validationRequest_freezeSnapshot',
    kind: 'FUNCTION',
    createdIn: '20260805090000_validation_requests',
    why: 'fonction du déclencheur qui fige le contexte de détection',
  },
  {
    name: 'validationRequest_freezeSnapshot_trg',
    kind: 'TRIGGER',
    createdIn: '20260805090000_validation_requests',
    why: 'déclencheur d’immuabilité du snapshot',
  },
  {
    name: 'ValidationRequest_fault_real_event_key',
    kind: 'INDEX',
    createdIn: '20260807140000_label_integrity',
    why: 'index unique PARTIEL : une étiquette FAULT_REAL par événement',
  },
  {
    name: 'MachineStateSpan_open_key',
    kind: 'INDEX',
    createdIn: '20260907120000_machine_state_spans',
    why: 'index unique PARTIEL : une seule période ouverte par machine',
  },
  {
    name: 'MachineStateSpan_interval_chk',
    kind: 'CONSTRAINT',
    createdIn: '20260907120000_machine_state_spans',
    why: 'CHECK : une période ne finit pas avant de commencer',
  },
  {
    name: 'MachineStateSpan_duration_chk',
    kind: 'CONSTRAINT',
    createdIn: '20260907120000_machine_state_spans',
    why: 'CHECK : durée jamais négative',
  },
  {
    name: 'AccessRole_global_slug_key',
    kind: 'INDEX',
    createdIn: '20261006120000_per_company_system_roles',
    why: 'index unique PARTIEL : un seul rôle global (super_admin) par slug',
  },
];

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Retire les commentaires SQL `--` (le marqueur d'autorisation est lu à part). */
const stripComments = (sql: string): string =>
  sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');

/** Vrai si ce SQL crée l'objet. */
export const createsObject = (sql: string, obj: UnmanagedDbObject): boolean => {
  const code = stripComments(sql);
  const n = `"?${escape(obj.name)}"?`;
  const patterns: Record<UnmanagedObjectKind, RegExp> = {
    INDEX: new RegExp(
      `CREATE\\s+(UNIQUE\\s+)?INDEX\\s+(IF\\s+NOT\\s+EXISTS\\s+)?${n}[\\s(]`,
      'i',
    ),
    CONSTRAINT: new RegExp(`ADD\\s+CONSTRAINT\\s+${n}\\s`, 'i'),
    TRIGGER: new RegExp(
      `CREATE\\s+(OR\\s+REPLACE\\s+)?TRIGGER\\s+${n}\\s`,
      'i',
    ),
    FUNCTION: new RegExp(
      `CREATE\\s+(OR\\s+REPLACE\\s+)?FUNCTION\\s+${n}\\s*\\(`,
      'i',
    ),
  };
  return patterns[obj.kind].test(code);
};

/**
 * Vrai si ce SQL supprime l'objet sans l'autoriser explicitement. Couvre
 * `DROP INDEX`, `DROP CONSTRAINT`, `DROP TRIGGER`, `DROP FUNCTION`, avec ou sans
 * `IF EXISTS` / `CONCURRENTLY`, guillemets ou non.
 */
export const dropsObject = (sql: string, obj: UnmanagedDbObject): boolean => {
  if (
    new RegExp(`--\\s*unmanaged-drop-ok:\\s*${escape(obj.name)}\\b`).test(sql)
  )
    return false;
  const code = stripComments(sql);
  const n = `"?${escape(obj.name)}"?`;
  const drop = new RegExp(
    `DROP\\s+${obj.kind}\\s+(CONCURRENTLY\\s+)?(IF\\s+EXISTS\\s+)?("?\\w+"?\\.)?${n}(\\s|;|\\(|$)`,
    'i',
  );
  return drop.test(code);
};
