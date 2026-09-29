import { createEntityAdapter, type EntityState } from '@ngrx/entity';
import { createFeature, createReducer, on } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { Machine } from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { machinesActions } from './machines.actions';

export const machinesAdapter = createEntityAdapter<Machine>({
  selectId: (machine) => machine.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export interface MachinesState extends EntityState<Machine> {
  readonly loading: boolean;
  readonly saving: boolean;
  readonly failure: ApiFailure | null;
  /**
   * Derniere machine creee : son matricule est la chaine a flasher sur le
   * Jetson, et cette creation est la seule occasion de la presenter dans le
   * flux.
   */
  readonly lastCreated: Machine | null;
  /**
   * Referentiels d'affectation.
   *
   * Ce ne sont PAS des doublons des slices `zones` et `staff` : ces slices ne
   * sont montes que si l'utilisateur ouvre leurs pages respectives. Cette
   * feature a besoin des memes donnees pour ses propres besoins, et les
   * charger ici la rend independante — une feature ne doit pas dependre du
   * cycle de vie d'une autre.
   */
  readonly assignableZones: readonly Zone[];
  readonly assignableTechnicians: readonly StaffMember[];
}

const initialState: MachinesState = machinesAdapter.getInitialState({
  loading: false,
  saving: false,
  failure: null,
  lastCreated: null,
  assignableZones: [],
  assignableTechnicians: [],
});

export const machinesFeature = createFeature({
  name: 'machines',
  reducer: createReducer(
    initialState,
    on(
      machinesActions.pageOpened,
      machinesActions.reloadRequested,
      (state): MachinesState => ({ ...state, loading: true, failure: null }),
    ),
    on(machinesActions.loadSucceeded, (state, { machines }): MachinesState =>
      machinesAdapter.setAll([...machines], { ...state, loading: false }),
    ),
    on(machinesActions.loadFailed, (state, { failure }): MachinesState => ({
      ...state,
      loading: false,
      failure,
    })),
    on(machinesActions.referencesLoaded, (state, { zones, technicians }): MachinesState => ({
      ...state,
      assignableZones: zones,
      // Seuls les techniciens sont assignables a une machine ; le serveur
      // refuse tout autre role en 400. Filtrer ici evite de le proposer.
      assignableTechnicians: technicians.filter((member) => member.role === 'TECHNICIAN'),
    })),

    on(
      machinesActions.createSubmitted,
      machinesActions.zoneAssignmentSubmitted,
      machinesActions.technicianAssigned,
      machinesActions.technicianUnassigned,
      machinesActions.deleteConfirmed,
      (state): MachinesState => ({ ...state, saving: true, failure: null }),
    ),
    on(machinesActions.createSucceeded, (state, { machine }): MachinesState =>
      machinesAdapter.addOne(machine, { ...state, saving: false, lastCreated: machine }),
    ),
    on(machinesActions.createDialogClosed, (state): MachinesState => ({
      ...state,
      lastCreated: null,
      failure: null,
    })),
    on(machinesActions.zoneAssignmentSucceeded, (state, { machine }): MachinesState =>
      // `upsertOne` et non `setOne` : la reponse de cet endpoint ne comporte
      // pas les techniciens, on ne veut donc pas ecraser ceux deja connus.
      machinesAdapter.upsertOne(machine, { ...state, saving: false }),
    ),
    on(machinesActions.technicianAssignmentSucceeded, (state, { machineId, technicians }): MachinesState =>
      machinesAdapter.updateOne({ id: machineId, changes: { technicians } }, { ...state, saving: false }),
    ),
    on(machinesActions.deleteSucceeded, (state, { id }): MachinesState =>
      machinesAdapter.removeOne(id, { ...state, saving: false }),
    ),
    on(machinesActions.writeFailed, (state, { failure }): MachinesState => ({
      ...state,
      saving: false,
      failure,
    })),

    on(machinesActions.machineChangedRemotely, (state, { machine }): MachinesState =>
      // La machine n'est mise a jour que si elle est deja connue : un evenement
      // portant sur une machine hors du perimetre courant (autre societe
      // pilotee, par exemple) ne doit rien injecter.
      state.entities[machine.id]
        ? machinesAdapter.upsertOne(machine, state)
        : state,
    ),
  ),
  extraSelectors: ({ selectMachinesState }) => ({
    ...machinesAdapter.getSelectors(selectMachinesState),
  }),
});
