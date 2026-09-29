import { createSelector } from '@ngrx/store';
import { machinesFeature } from './machines.reducer';
import type { Machine } from '@domain/machines/machine.model';
import type { MachineZoneRef } from '@domain/machines/machine.model';

const { selectAll, selectAssignableZones, selectAssignableTechnicians } = machinesFeature;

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
 *
 * Selecteur memoise : le regroupement n'est recalcule que si les machines ou
 * les zones changent, jamais a chaque cycle de detection comme le ferait un
 * appel de methode depuis le template.
 */
export const selectMachinesByZone = createSelector(
  selectAll,
  selectAssignableZones,
  (machines, zones): readonly MachineGroup[] => {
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
        (rank.get(a.zone.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.zone.id) ?? Number.MAX_SAFE_INTEGER) ||
        a.zone.name.localeCompare(b.zone.name, 'fr'),
    );

    return unassigned.length > 0 ? [{ zone: null, machines: unassigned }, ...grouped] : grouped;
  },
);

/** Machines sur lesquelles aucun boitier n'est branche. */
export const selectUnlinkedMachineCount = createSelector(
  selectAll,
  (machines) => machines.filter((machine) => machine.jetson === null).length,
);

export const selectAssignableTechniciansList = selectAssignableTechnicians;
