import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { ErrorState } from '@shared/ui/state-views';
import type { TagSeverity } from '@shared/labels';
import {
  PLANNED_STOP_TYPE_LABELS,
  type CreatePlannedStopCommand,
  type PlannedStop,
  type PlannedStopPhase,
} from '@domain/planned-stops/planned-stop.model';
import { PlannedStopDialog, type StopMachineOption } from '../../components/planned-stop-dialog/planned-stop-dialog';
import { PlannedStopsStore, type PlannedStopRow } from '../../planned-stops.store';

const PHASES: Readonly<Record<PlannedStopPhase, { label: string; severity: TagSeverity }>> = {
  ONGOING: { label: 'En cours', severity: 'warn' },
  UPCOMING: { label: 'Planifié', severity: 'info' },
  PAST: { label: 'Passé', severity: 'secondary' },
};

interface StopViewRow extends PlannedStopRow {
  readonly phaseView: { readonly label: string; readonly severity: TagSeverity };
}

/**
 * Arrets planifies — une machine a l'arret pour une maintenance prevue ne
 * doit pas declencher d'alerte. Declarer la fenetre ici evite ces fausses
 * alertes, et qu'on prenne l'habitude de les ignorer.
 */
@Component({
  selector: 'app-planned-stops-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ButtonModule, TableModule, TagModule, ErrorState, PlannedStopDialog],
  providers: [PlannedStopsStore],
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .intro {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0;
      max-width: 56rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .window {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
    .row-actions {
      text-align: right;
    }
  `,
  template: `
    <div class="toolbar">
      <p class="intro">
        Pendant une fenêtre déclarée, l'arrêt de la machine est attendu : il ne déclenche ni alerte ni escalade.
      </p>
      <div class="actions">
        @if (store.pastCount()) {
          <p-button
            size="small"
            severity="secondary"
            [text]="true"
            [label]="store.showPast() ? 'Masquer les arrêts passés' : 'Afficher les ' + store.pastCount() + ' arrêts passés'"
            (onClick)="store.toggleShowPast()"
          />
        }
        @if (canCreate()) {
          <p-button
            label="Planifier un arrêt"
            icon="pi pi-plus"
            [disabled]="!machineOptions().length"
            (onClick)="openCreate()"
          />
        }
      </div>
    </div>

    @if (store.loadFailure() && !store.entities().length) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.load(null)" />
    } @else {
      <p-table
        [value]="rows()"
        [loading]="store.loading() && !store.loaded()"
        dataKey="stop.id"
        size="small"
        [rowTrackBy]="trackById"
        [tableStyle]="{ 'min-width': '40rem' }"
      >
        <ng-template #header>
          <tr>
            <th scope="col">Machine</th>
            <th scope="col">Type</th>
            <th scope="col">Fenêtre</th>
            <th scope="col">Statut</th>
            <th scope="col" style="width: 4rem"><span class="p-hidden-accessible">Actions</span></th>
          </tr>
        </ng-template>
        <ng-template #body let-row>
          <tr>
            <td>{{ row.stop.machineName }}</td>
            <td>
              {{ typeLabels[row.stop.type] ?? row.stop.type }}
              @if (row.stop.description) {
                <div class="muted">{{ row.stop.description }}</div>
              }
            </td>
            <td class="window">
              {{ row.stop.startAt | date: 'short' }} → {{ row.stop.endAt | date: 'short' }}
            </td>
            <td><p-tag [value]="row.phaseView.label" [severity]="row.phaseView.severity" /></td>
            <td class="row-actions">
              @if (canDelete()) {
                <p-button
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  size="small"
                  [ariaLabel]="'Supprimer l’arrêt de ' + row.stop.machineName"
                  (onClick)="confirmDelete(row.stop)"
                />
              }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr>
            <td colspan="5" style="text-align: center; padding: 2rem">
              {{ store.pastCount() && !store.showPast() ? 'Aucun arrêt en cours ou à venir.' : 'Aucun arrêt planifié.' }}
            </td>
          </tr>
        </ng-template>
      </p-table>
    }

    <app-planned-stop-dialog
      [visible]="dialogOpen()"
      [machineOptions]="machineOptions()"
      [saving]="store.saving()"
      [failureMessage]="dialogOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="create($event)"
      (close)="dialogOpen.set(false)"
    />
  `,
})
export class PlannedStopsPage {
  protected readonly store = inject(PlannedStopsStore);
  private readonly machines = inject(LiveMachinesStore);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('plannedstop:create');
  protected readonly canDelete = this.permissions.can('plannedstop:delete');

  protected readonly typeLabels = PLANNED_STOP_TYPE_LABELS;
  protected readonly dialogOpen = signal(false);

  protected readonly rows = computed((): StopViewRow[] =>
    this.store.visibleRows().map((row) => ({ ...row, phaseView: PHASES[row.phase] })),
  );
  protected readonly trackById = (_: number, row: StopViewRow) => row.stop.id;
  protected readonly machineOptions = computed((): readonly StopMachineOption[] =>
    this.machines.machines().map((machine) => ({
      value: machine.id,
      label: machine.zone ? `${machine.name} (${machine.zone.name})` : machine.name,
    })),
  );

  constructor() {
    this.machines.ensureLoaded();
  }

  protected openCreate(): void {
    this.store.clearFailure();
    this.dialogOpen.set(true);
  }

  protected async create(command: CreatePlannedStopCommand): Promise<void> {
    if (await this.store.create(command)) this.dialogOpen.set(false);
  }

  protected async confirmDelete(stop: PlannedStop): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer l’arrêt planifié',
      message: `L'arrêt « ${PLANNED_STOP_TYPE_LABELS[stop.type] ?? stop.type} » de la machine ${stop.machineName} sera supprimé.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(stop.id);
  }
}
