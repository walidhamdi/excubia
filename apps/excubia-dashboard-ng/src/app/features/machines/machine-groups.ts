import type { Machine, MachineZoneRef } from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';

export interface MachineGroup {
  readonly zone: MachineZoneRef | null;
  readonly machines: readonly Machine[];
}

/**
 * Machines regroupees par zone, les non-assignees en tete.
 *
 * Les groupes se construisent depuis la zone PORTEE PAR CHAQUE MACHINE, pas
 * depuis le referentiel des zones : si ce dernier n'a pas (encore) charge, une
 * machine rattachee doit rester visible. Le referentiel ne sert qu'a ordonner.
 */
export const groupMachinesByZone = (
  machines: readonly Machine[],
  zones: readonly Zone[],
): readonly MachineGroup[] => {
  const unassigned = machines.filter((machine) => machine.zone === null);

  const byZone = new Map<string, { zone: MachineZoneRef; machines: Machine[] }>();
  for (const machine of machines) {
    if (!machine.zone) continue;
    const group = byZone.get(machine.zone.id) ?? { zone: machine.zone, machines: [] };
    group.machines.push(machine);
    byZone.set(machine.zone.id, group);
  }

  const rank = new Map(zones.map((zone, index) => [zone.id, index]));
  const grouped = [...byZone.values()].sort(
    (a, b) =>
      (rank.get(a.zone.id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.zone.id) ?? Number.MAX_SAFE_INTEGER) ||
      a.zone.name.localeCompare(b.zone.name, 'fr'),
  );

  return unassigned.length > 0 ? [{ zone: null, machines: unassigned }, ...grouped] : grouped;
};

/** Minuscules sans accents : « emaillage » doit trouver « Émaillage ». */
export const normalizeSearch = (text: string): string =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').trim();

/** Recherche plein texte sur les champs visibles d'une ligne ; vide = tout correspond. */
export const matchesSearch = (machine: Machine, term: string): boolean => {
  const needle = normalizeSearch(term);
  if (!needle) return true;
  return [
    machine.name,
    machine.matricule,
    machine.brand,
    machine.type,
    machine.line,
    machine.zone?.name,
    machine.jetson?.label,
  ].some((field) => field && normalizeSearch(field).includes(needle));
};
