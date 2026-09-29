import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { Machine, MachineStatus } from '@domain/machines/machine.model';
import type { MachineGroup } from '../../store/machines.selectors';

const STATUS_SEVERITY: Readonly<Record<MachineStatus, 'success' | 'warn' | 'danger' | 'secondary' | 'info'>> =
  {
    RUNNING: 'success',
    IDLE: 'warn',
    ERROR: 'danger',
    OFF: 'secondary',
    MAINTENANCE: 'info',
    PLANNED_STOP: 'info',
  };

/**
 * Machines regroupees par zone — presentationnel.
 *
 * Le regroupement est calcule par un selecteur memoise et fourni tel quel : ce
 * composant n'effectue aucun tri ni filtrage, ce qui garantit qu'aucune logique
 * ne se duplique entre le Store et la vue.
 */
@Component({
  selector: 'app-machine-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule],
  styles: `
    .group {
      margin-bottom: 1.5rem;
    }
    .group__title {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.875rem;
      font-weight: 700;
      color: var(--p-primary-color);
      margin-bottom: 0.625rem;
    }
    .group__title--unassigned {
      color: var(--p-orange-400, #f59e0b);
    }
    .machine {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      margin-bottom: 0.5rem;
      background: var(--p-content-background);
    }
    .machine__name {
      font-weight: 600;
    }
    .machine__meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    .machine__matricule {
      font-family: ui-monospace, monospace;
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    .machine__badges {
      display: flex;
      gap: 0.375rem;
      margin-top: 0.375rem;
      flex-wrap: wrap;
    }
    .machine__actions {
      display: flex;
      gap: 0.375rem;
      flex-shrink: 0;
    }
    .empty {
      padding: 2.5rem;
      text-align: center;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    @for (group of groups(); track group.zone?.id ?? 'unassigned') {
      <section class="group">
        <div class="group__title" [class.group__title--unassigned]="group.zone === null">
          <i [class]="group.zone === null ? 'pi pi-exclamation-triangle' : 'pi pi-map-marker'"></i>
          <span>{{ group.zone?.name ?? 'Machines non assignees a une zone' }}</span>
          <span style="font-weight: 400; color: var(--p-text-muted-color)">
            ({{ group.machines.length }})
          </span>
        </div>

        @for (machine of group.machines; track machine.id) {
          <article class="machine">
            <div>
              <div class="machine__name">{{ machine.name }}</div>
              <div class="machine__meta">
                {{ machine.brand || '—' }} · {{ machine.type || '—' }} · Ligne :
                {{ machine.line ?? '—' }}
              </div>
              <div class="machine__badges">
                <p-tag [value]="machine.status" [severity]="statusSeverity(machine)" />
                @if (machine.jetson; as jetson) {
                  <p-tag
                    [value]="'Boîtier ' + jetson.label + (jetson.online ? ' · en ligne' : ' · hors ligne')"
                    [severity]="jetson.online ? 'info' : 'secondary'"
                  />
                } @else {
                  <p-tag value="Aucun boîtier branché" severity="warn" />
                }
                @if (machine.technicians.length > 0) {
                  <p-tag [value]="machine.technicians.length + ' technicien(s)'" severity="success" />
                }
              </div>
              <div class="machine__matricule">matricule {{ machine.matricule }}</div>
            </div>

            <div class="machine__actions">
              @if (canAssign()) {
                <p-button
                  label="Zone & techniciens"
                  icon="pi pi-map-marker"
                  severity="secondary"
                  [outlined]="true"
                  size="small"
                  (onClick)="assignmentRequested.emit(machine)"
                />
              }
              @if (canDelete()) {
                <p-button
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  size="small"
                  (onClick)="deleteRequested.emit(machine)"
                />
              }
            </div>
          </article>
        }
      </section>
    } @empty {
      <div class="empty">Aucune machine. Creez-en une pour obtenir son matricule.</div>
    }
  `,
})
export class MachineList {
  readonly groups = input.required<readonly MachineGroup[]>();
  readonly canAssign = input<boolean>(false);
  readonly canDelete = input<boolean>(false);

  readonly assignmentRequested = output<Machine>();
  readonly deleteRequested = output<Machine>();

  protected statusSeverity(machine: Machine): 'success' | 'warn' | 'danger' | 'secondary' | 'info' {
    return STATUS_SEVERITY[machine.status];
  }
}
