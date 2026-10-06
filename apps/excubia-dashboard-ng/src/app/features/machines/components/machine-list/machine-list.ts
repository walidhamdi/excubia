import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { Machine } from '@domain/machines/machine.model';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState } from '@shared/ui/state-views';
import type { MachineGroup } from '../../machine-groups';
import { displayState } from '../../machine-display';

/**
 * Machines regroupees par zone — presentationnel.
 *
 * Le regroupement arrive calcule par le store ; ce composant ne trie ni ne
 * filtre. Il ne fait que preparer l'affichage de chaque ligne, une fois par
 * changement de donnees et non a chaque cycle de detection.
 */
@Component({
  selector: 'app-machine-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ButtonModule, TagModule, StatusTag, EmptyState],
  styles: `
    .group {
      margin-bottom: 1.25rem;
    }
    .group__title {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.8125rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.5rem;
    }
    .group__title--unassigned {
      color: var(--p-orange-500);
    }
    .count {
      font-weight: 400;
    }
    .machine {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.625rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      margin-bottom: 0.375rem;
      background: var(--p-content-background);
    }
    .machine:hover {
      background: var(--p-content-hover-background);
    }
    .machine__main {
      min-width: 0;
      flex: 1;
    }
    .machine__name {
      font-weight: 600;
      color: var(--p-text-color);
      text-decoration: none;
    }
    .machine__name:hover,
    .machine__name:focus-visible {
      color: var(--p-primary-color);
      text-decoration: underline;
    }
    .machine__meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    .machine__badges {
      display: flex;
      gap: 0.375rem;
      margin-top: 0.375rem;
      flex-wrap: wrap;
    }
    .machine__matricule {
      font-family: ui-monospace, monospace;
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
      word-break: break-all;
    }
    .machine__actions {
      display: flex;
      gap: 0.25rem;
      flex-shrink: 0;
    }
    @media (max-width: 480px) {
      .machine {
        flex-direction: column;
        align-items: stretch;
      }
      .machine__actions {
        justify-content: flex-end;
      }
    }
  `,
  template: `
    @for (group of view(); track group.key) {
      <section class="group" [attr.aria-label]="group.title">
        <h2
          class="group__title"
          [class.group__title--unassigned]="group.unassigned"
          data-tour="machines-group"
        >
          <i
            [class]="group.unassigned ? 'pi pi-exclamation-triangle' : 'pi pi-map-marker'"
            aria-hidden="true"
          ></i>
          <span>{{ group.title }}</span>
          <span class="count">({{ group.rows.length }})</span>
        </h2>

        @for (row of group.rows; track row.machine.id) {
          <article class="machine" data-tour="machine-row">
            <div class="machine__main">
              <a class="machine__name" [routerLink]="[row.machine.id]">{{ row.machine.name }}</a>
              <div class="machine__meta">
                {{ row.machine.brand || '—' }} · {{ row.machine.type || '—' }} · Ligne
                {{ row.machine.line ?? '—' }}
              </div>
              <div class="machine__badges">
                <app-status-tag
                  data-tour="machine-state"
                  [kind]="row.state.kind"
                  [value]="row.state.value"
                />
                @if (row.machine.jetson; as jetson) {
                  <p-tag
                    data-tour="machine-jetson"
                    [value]="
                      'Boîtier ' + jetson.label + (jetson.online ? ' · en ligne' : ' · hors ligne')
                    "
                    [severity]="jetson.online ? 'info' : 'secondary'"
                  />
                } @else {
                  <p-tag data-tour="machine-jetson" value="Aucun boîtier branché" severity="warn" />
                }
                @if (row.machine.technicians.length > 0) {
                  <p-tag
                    data-tour="machine-technicians"
                    [value]="row.machine.technicians.length + ' technicien(s)'"
                    severity="secondary"
                  />
                }
              </div>
              <div class="machine__matricule" data-tour="machine-matricule">matricule {{ row.machine.matricule }}</div>
            </div>

            <div class="machine__actions">
              @if (canAssign()) {
                <p-button
                  data-tour="machine-assign"
                  icon="pi pi-users"
                  severity="secondary"
                  [text]="true"
                  size="small"
                  [ariaLabel]="'Zone et techniciens de ' + row.machine.name"
                  (onClick)="assignmentRequested.emit(row.machine)"
                />
              }
              @if (canDelete()) {
                <p-button
                  data-tour="machine-delete"
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  size="small"
                  [ariaLabel]="'Supprimer ' + row.machine.name"
                  (onClick)="deleteRequested.emit(row.machine)"
                />
              }
              <a
                data-tour="machine-open"
                class="p-button p-button-text p-button-sm p-button-icon-only"
                [routerLink]="[row.machine.id]"
                [attr.aria-label]="'Ouvrir la fiche de ' + row.machine.name"
              >
                <i class="pi pi-chevron-right" aria-hidden="true"></i>
              </a>
            </div>
          </article>
        }
      </section>
    } @empty {
      <app-empty-state [message]="emptyMessage()" icon="pi pi-cog" />
    }
  `,
})
export class MachineList {
  readonly groups = input.required<readonly MachineGroup[]>();
  readonly canAssign = input(false);
  readonly canDelete = input(false);
  readonly emptyMessage = input('Aucune machine.');

  readonly assignmentRequested = output<Machine>();
  readonly deleteRequested = output<Machine>();

  protected readonly view = computed(() =>
    this.groups().map((group) => ({
      key: group.zone?.id ?? 'unassigned',
      unassigned: group.zone === null,
      title: group.zone?.name ?? 'Machines non assignées à une zone',
      rows: group.machines.map((machine) => ({ machine, state: displayState(machine) })),
    })),
  );
}
