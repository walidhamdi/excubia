import type { EscalationRule, Recipient } from '@domain/escalation/escalation.model';

export interface RuleGroup {
  readonly key: string;
  readonly label: string;
  readonly hint: string | null;
  readonly rules: readonly EscalationRule[];
}

const byName = (a: EscalationRule, b: EscalationRule) => a.name.localeCompare(b.name, 'fr');

/**
 * Regroupement d'affichage, dans l'ordre ou le serveur les apparie :
 * machine nommee d'abord (la plus specifique), puis par zone, puis les
 * regles sans zone, et le repli par defaut en dernier.
 */
export const groupRules = (rules: readonly EscalationRule[]): readonly RuleGroup[] => {
  const machine: EscalationRule[] = [];
  const byZone = new Map<string, EscalationRule[]>();
  const anyZone: EscalationRule[] = [];
  const fallback: EscalationRule[] = [];

  for (const rule of rules) {
    if (rule.isDefault && !rule.machineId) fallback.push(rule);
    else if (rule.machineId) machine.push(rule);
    else if (rule.zone) byZone.set(rule.zone, [...(byZone.get(rule.zone) ?? []), rule]);
    else anyZone.push(rule);
  }

  const groups: RuleGroup[] = [];
  if (machine.length) {
    groups.push({
      key: 'machine',
      label: 'Machines ciblées',
      hint: 'Prioritaires sur tout critère de zone ou de marque.',
      rules: machine.sort(byName),
    });
  }
  for (const zone of [...byZone.keys()].sort((a, b) => a.localeCompare(b, 'fr'))) {
    groups.push({ key: `zone:${zone}`, label: zone, hint: null, rules: byZone.get(zone)!.sort(byName) });
  }
  if (anyZone.length) {
    groups.push({ key: 'any', label: 'Toutes zones', hint: 'Critères de marque, de type ou de priorité.', rules: anyZone.sort(byName) });
  }
  if (fallback.length) {
    groups.push({
      key: 'default',
      label: 'Par défaut',
      hint: 'Utilisées quand aucune autre règle ne correspond.',
      rules: fallback.sort(byName),
    });
  }
  return groups;
};

/**
 * Destinataires proposes pour une regle de zone : le personnel de la zone,
 * avec REPLI sur toute la societe si personne n'y est rattache — sans ce
 * repli, une zone sans personnel donnait une liste vide et un niveau
 * impossible a remplir.
 */
export const eligibleRecipients = (recipients: readonly Recipient[], zone: string | null): readonly Recipient[] => {
  const term = zone?.trim().toLocaleLowerCase('fr');
  if (!term) return recipients;
  const matched = recipients.filter((recipient) =>
    recipient.zoneLabels.some((label) => label.toLocaleLowerCase('fr') === term),
  );
  return matched.length ? matched : recipients;
};
