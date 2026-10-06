import type { Prisma } from '@prisma/client';

/** Ce que le rapprochement lit d'une regle : ses niveaux et leurs destinataires. */
export const RULE_WITH_LEVELS = {
  levels: { include: { users: true }, orderBy: { level: 'asc' as const } },
} satisfies Prisma.EscalationRuleInclude;

export type RuleWithLevels = Prisma.EscalationRuleGetPayload<{
  include: typeof RULE_WITH_LEVELS;
}>;

/** Les criteres de la machine sur lesquels une regle peut porter. */
export interface RuleTarget {
  id: string;
  zone: string | null;
  brand: string | null;
  type: string | null;
}

/**
 * Choisit la regle d'escalade d'une machine parmi les regles ACTIVES de SA
 * societe (le filtre societe + `isActive` est a la charge de l'appelant, dans
 * la requete qui les charge).
 *
 * C'etait jusqu'ici jusqu'a huit `findFirst` successifs, un par palier, soit
 * neuf allers-retours avec la lecture de la machine — et le tout DEUX fois par
 * ordre ouvert (verification de la politique, puis escalade), plus une fois
 * par ordre ouvert toutes les 30 s dans le cron. Une societe a quelques
 * dizaines de regles au plus : les charger une fois et trancher ici est
 * moins cher des le deuxieme palier.
 *
 * LA PRECEDENCE EST CELLE DES `findFirst`, palier pour palier — y compris ce
 * qu'elle a de surprenant : les paliers « marque seule » et « priorite » ne
 * contraignent pas le type. L'egalite est stricte (sensible a la casse, `''`
 * distinct de `null`), comme en SQL.
 *
 * A palier egal, la plus ANCIENNE gagne (ordre de `rules`, trie par
 * `createdAt` puis `id` au chargement). Le `findFirst` sans `orderBy` rendait
 * l'ordre physique de la table, en pratique le meme, mais sans garantie.
 */
export function matchRule(
  rules: readonly RuleWithLevels[],
  machine: RuleTarget,
  priority: string,
): RuleWithLevels | null {
  const generic = rules.filter((r) => r.machineId === null);
  const first = (test: (r: RuleWithLevels) => boolean) =>
    generic.find(test) ?? null;

  return (
    // 0. LA MACHINE elle-meme — plus specifique que n'importe quel critere.
    //    Une regle qui NOMME la machine a ete ecrite pour elle.
    rules.find((r) => r.machineId === machine.id) ??
    // 1. Zone + marque + type
    first(
      (r) =>
        r.zone === machine.zone &&
        r.brand === machine.brand &&
        r.machineType === machine.type,
    ) ??
    // 2. Zone + marque
    first(
      (r) =>
        r.zone === machine.zone &&
        r.brand === machine.brand &&
        r.machineType === null,
    ) ??
    // 3. Zone + type
    first(
      (r) =>
        r.zone === machine.zone &&
        r.brand === null &&
        r.machineType === machine.type,
    ) ??
    // 4. Zone seule
    first(
      (r) =>
        r.zone === machine.zone && r.brand === null && r.machineType === null,
    ) ??
    // 5. Marque seule — le type n'y est PAS contraint
    first((r) => r.brand === machine.brand && r.zone === null) ??
    // 6. Priorite de l'ordre — type NON contraint non plus
    first(
      (r) => r.priority === priority && r.zone === null && r.brand === null,
    ) ??
    // 7. Regle par defaut de la societe
    first((r) => r.isDefault)
  );
}
