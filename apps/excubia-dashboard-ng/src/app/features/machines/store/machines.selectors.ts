import { createSelector } from '@ngrx/store';
import { machinesFeature } from './machines.reducer';
import type { Machine } from '@core/machines/machine.model';
import type { Zone } from '@core/zones/zone.model';

const { selectAll, selectAssignableZones, selectAssignableTechnicians } = machinesFeature;

export interface MachineGroup {
  readonly zone: Zone | null;
  readonly machines: readonly Machine[];
}

/**
 * Machines regroupees par zone, les non-assignees en tete.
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
    const grouped = zones
      .map((zone) => ({
        zone,
        machines: machines.filter((machine) => machine.zone?.id === zone.id),
      }))
      .filter((group) => group.machines.length > 0);

    return unassigned.length > 0 ? [{ zone: null, machines: unassigned }, ...grouped] : grouped;
  },
);

/** Machines declarees mais qu'aucun Jetson n'a encore rejointes. */
export const selectUnlinkedMachineCount = createSelector(
  selectAll,
  (machines) => machines.filter((machine) => !machine.jetson.isLinked).length,
);

export const selectAssignableTechniciansList = selectAssignableTechnicians;
