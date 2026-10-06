import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { TabsModule } from 'primeng/tabs';
import { ProgressBarModule } from 'primeng/progressbar';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { PageHeader } from '@shared/ui/page-header';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { EventList } from '../../components/event-list/event-list';
import { FaultHistory } from '../../components/fault-history/fault-history';
import { JetsonPanel } from '../../components/jetson-panel/jetson-panel';
import {
  PlannedStopsPanel,
  type PlannedStopDraft,
} from '../../components/planned-stops-panel/planned-stops-panel';
import { displayState } from '../../machine-display';
import { EVENTS_PAGE_SIZE, MachineConfigStore, type ConfigTab } from '../../machine-config.store';

interface TabDefinition {
  readonly value: ConfigTab;
  readonly label: string;
}

/**
 * Configuration d'une machine — CONTENEUR.
 *
 * Onglets filtres par permission : un onglet dont l'utilisateur ne peut rien
 * lire n'est pas propose. L'onglet actif est un etat visuel local.
 */
@Component({
  selector: 'app-machine-config-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ButtonModule,
    SelectModule,
    TabsModule,
    ProgressBarModule,
    PageHeader,
    StatusTag,
    EmptyState,
    ErrorState,
    LoadingState,
    EventList,
    FaultHistory,
    JetsonPanel,
    PlannedStopsPanel,
  ],
  providers: [MachineConfigStore],
  styles: `
    .summary {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-bottom: 1rem;
    }
    .mono {
      font-family: ui-monospace, monospace;
      word-break: break-all;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      max-width: 24rem;
    }
    label,
    .label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.375rem;
      max-width: 40rem;
    }
    section + section {
      margin-top: 1.5rem;
    }
    h2 {
      font-size: 0.9375rem;
      margin: 0 0 0.75rem;
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.375rem 1rem;
      margin: 0.75rem 0 0;
      font-size: 0.8125rem;
    }
    dt {
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
    }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .pager {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.75rem;
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
    .email {
      color: var(--p-text-muted-color);
      margin-left: 0.5rem;
    }
    .danger-zone {
      padding: 1rem;
      border: 1px solid var(--p-red-300);
      border-radius: var(--p-content-border-radius);
    }
  `,
  template: `
    @if (store.machine(); as m) {
      <app-page-header
        [title]="'Configuration — ' + m.name"
        [subtitle]="(m.brand || '—') + ' · ' + (m.type || '—')"
      >
        <p-button
          label="Fiche machine"
          icon="pi pi-arrow-left"
          severity="secondary"
          [text]="true"
          [routerLink]="['/machines', m.id]"
        />
      </app-page-header>

      <div class="summary">
        <app-status-tag [kind]="state().kind" [value]="state().value" />
        <span
          >matricule <span class="mono">{{ m.matricule }}</span></span
        >
      </div>

      <p-tabs [value]="tab()" (valueChange)="selectTab($event)" [scrollable]="true">
        <p-tablist>
          @for (definition of tabs(); track definition.value) {
            <p-tab [value]="definition.value">{{ definition.label }}</p-tab>
          }
        </p-tablist>
        <p-tabpanels>
          <p-tabpanel value="general">
            <section aria-labelledby="zone-title">
              <h2 id="zone-title">Zone</h2>
              <div class="field">
                <label for="machineZone">Zone de la machine</label>
                <p-select
                  inputId="machineZone"
                  [options]="zoneOptions()"
                  [ngModel]="m.zone?.id ?? null"
                  (ngModelChange)="assignZone($event)"
                  optionLabel="name"
                  optionValue="id"
                  placeholder="Non assignée"
                  [showClear]="true"
                  [disabled]="!canBindZone() || store.saving()"
                  appendTo="body"
                />
              </div>
              <div class="hint">
                La zone décide quelles règles d'escalade s'appliquent. Seules les zones de la
                société de cette machine sont proposées — le serveur refuse les autres.
              </div>
            </section>

            <section aria-labelledby="learning-title">
              <h2 id="learning-title">Mode d'apprentissage</h2>
              <app-status-tag kind="learning" [value]="m.learningMode" />
              @if (store.learning(); as learning) {
                @if (learning.mode !== 'ACTIVE') {
                  <div style="margin-top: 0.75rem; max-width: 24rem">
                    <p-progressbar
                      [value]="learning.progress"
                      [showValue]="true"
                      aria-label="Progression de l'apprentissage"
                    />
                  </div>
                }
                <dl>
                  @if (learning.startedAt) {
                    <dt>Démarré</dt>
                    <dd>{{ learning.startedAt | date: 'short' }}</dd>
                  }
                  @if (learning.mode !== 'ACTIVE') {
                    <dt>Jours restants</dt>
                    <dd>
                      {{ learning.daysRemaining
                      }}{{ learning.durationDays ? ' sur ' + learning.durationDays : '' }}
                    </dd>
                  }
                  <dt>Événements observés</dt>
                  <dd>{{ learning.eventsObserved }}</dd>
                  <dt>Cycles observés</dt>
                  <dd>{{ learning.cyclesObserved }}</dd>
                </dl>
                @if (learning.ready) {
                  <div class="hint">
                    Observation terminée : la machine est prête à passer en validation.
                  </div>
                }
              }
              <div class="hint">
                Le changement de mode se fait depuis les réglages d'apprentissage.
              </div>
            </section>

            @if (canDelete()) {
              <section class="danger-zone" aria-labelledby="delete-title">
                <h2 id="delete-title">Supprimer la machine</h2>
                <p class="hint">
                  Suppression définitive, avec ses événements et ses ordres de réparation.
                </p>
                <p-button
                  label="Supprimer la machine"
                  icon="pi pi-trash"
                  severity="danger"
                  [loading]="store.saving()"
                  (onClick)="confirmDelete()"
                />
              </section>
            }
          </p-tabpanel>

          <p-tabpanel value="jetson">
            @if (store.healthFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.retryTab('jetson')" />
            } @else {
              <app-jetson-panel
                [jetson]="m.jetson"
                [health]="store.health()"
                [available]="store.available()"
                [canBind]="canBindJetson()"
                [saving]="store.saving()"
                (bind)="store.bindJetson($event)"
                (claim)="store.claimJetson($event)"
                (unbind)="confirmUnbind($event)"
              />
            }
          </p-tabpanel>

          <p-tabpanel value="events">
            @if (store.timelineFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.retryTab('events')" />
            } @else if (store.timeline(); as page) {
              @if (page.total === 0) {
                <app-empty-state
                  icon="pi pi-wave-pulse"
                  message="Aucun événement enregistré pour cette machine."
                />
              } @else {
                <div class="toolbar">
                  <label for="sensorFilter">Capteur</label>
                  <p-select
                    inputId="sensorFilter"
                    [options]="store.sensorOptions()"
                    [ngModel]="store.sensorFilter()"
                    (ngModelChange)="store.setSensorFilter($event)"
                    optionLabel="label"
                    optionValue="value"
                    appendTo="body"
                  />
                </div>
                <app-event-list
                  [events]="store.filteredEvents()"
                  emptyMessage="Aucun événement de ce capteur sur cette page."
                />
                <div class="pager">
                  <p-button
                    icon="pi pi-chevron-left"
                    severity="secondary"
                    [outlined]="true"
                    size="small"
                    ariaLabel="Page précédente"
                    [disabled]="page.skip === 0 || store.timelineLoading()"
                    (onClick)="store.loadEventsPage(page.skip - pageSize)"
                  />
                  <span>{{ pageLabel() }}</span>
                  <p-button
                    icon="pi pi-chevron-right"
                    severity="secondary"
                    [outlined]="true"
                    size="small"
                    ariaLabel="Page suivante"
                    [disabled]="page.skip + page.take >= page.total || store.timelineLoading()"
                    (onClick)="store.loadEventsPage(page.skip + pageSize)"
                  />
                </div>
              }
            } @else {
              <app-loading-state [rows]="5" />
            }
          </p-tabpanel>

          <p-tabpanel value="faults">
            @if (store.faultsFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.retryTab('faults')" />
            } @else if (store.faults(); as faults) {
              <app-fault-history [faults]="faults" />
            } @else {
              <app-loading-state [rows]="4" />
            }
          </p-tabpanel>

          <p-tabpanel value="stops">
            @if (store.stopsFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.retryTab('stops')" />
            } @else if (store.stops(); as stops) {
              <app-planned-stops-panel
                [stops]="stops"
                [canCreate]="canCreateStop()"
                [canDelete]="canDeleteStop()"
                [saving]="store.saving()"
                [formVersion]="stopFormVersion()"
                (submitted)="createStop($event)"
                (deleted)="confirmDeleteStop($event)"
              />
            } @else {
              <app-loading-state [rows]="3" />
            }
          </p-tabpanel>

          <p-tabpanel value="technicians">
            <div class="hint" style="margin: 0 0 0.75rem">
              Un technicien ne voit que les machines qui lui sont assignées.
            </div>
            @if (technicianRows().length === 0) {
              <app-empty-state
                icon="pi pi-users"
                message="Aucun technicien dans cette société — créez-en un depuis la page Personnel."
              />
            } @else {
              <ul>
                @for (technician of technicianRows(); track technician.id) {
                  <li>
                    <span
                      >{{ technician.name }}<span class="email">{{ technician.email }}</span></span
                    >
                    @if (canAssignTechnician()) {
                      @if (technician.assigned) {
                        <p-button
                          label="Retirer"
                          severity="danger"
                          [text]="true"
                          size="small"
                          [disabled]="store.saving()"
                          (onClick)="
                            store.unassignTechnician({
                              machineId: m.id,
                              technicianId: technician.id,
                            })
                          "
                        />
                      } @else {
                        <p-button
                          label="Assigner"
                          severity="secondary"
                          [outlined]="true"
                          size="small"
                          [disabled]="store.saving()"
                          (onClick)="
                            store.assignTechnician({ machineId: m.id, technicianId: technician.id })
                          "
                        />
                      }
                    } @else if (technician.assigned) {
                      <span class="label">Assigné</span>
                    }
                  </li>
                }
              </ul>
            }
          </p-tabpanel>
        </p-tabpanels>
      </p-tabs>
    } @else if (store.missing()) {
      <app-page-header title="Configuration machine" />
      <app-empty-state
        icon="pi pi-search"
        message="Machine introuvable, ou hors de votre périmètre."
      >
        <div style="margin-top: 1rem">
          <p-button label="Retour aux machines" routerLink="/machines" />
        </div>
      </app-empty-state>
    } @else if (store.machineFailure(); as failure) {
      <app-page-header title="Configuration machine" />
      <app-error-state [message]="failure.message" (retry)="store.open(id())" />
    } @else {
      <app-page-header title="Configuration machine" />
      <app-loading-state [rows]="6" />
    }
  `,
})
export class MachineConfigPage {
  /** Parametre de route `:id`. */
  readonly id = input.required<string>();

  protected readonly store = inject(MachineConfigStore);
  private readonly router = inject(Router);
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canBindZone = this.permissions.can('machine:bind-zone');
  protected readonly canAssignTechnician = this.permissions.can('machine:assign-technician');
  protected readonly canDelete = this.permissions.can('machine:delete');
  protected readonly canBindJetson = this.permissions.can('jetson:bind-machine');
  protected readonly canCreateStop = this.permissions.can('plannedstop:create');
  protected readonly canDeleteStop = this.permissions.can('plannedstop:delete');
  private readonly canReadTickets = this.permissions.can('ticket:read');
  private readonly canReadStops = this.permissions.can('plannedstop:read');

  protected readonly pageSize = EVENTS_PAGE_SIZE;
  protected readonly tab = signal<ConfigTab>('general');
  protected readonly stopFormVersion = signal(0);

  protected readonly tabs = computed<readonly TabDefinition[]>(() => [
    { value: 'general', label: 'Général' },
    { value: 'jetson', label: 'Boîtier' },
    { value: 'events', label: 'Événements' },
    ...(this.canReadTickets() ? [{ value: 'faults' as const, label: 'Pannes' }] : []),
    ...(this.canReadStops() ? [{ value: 'stops' as const, label: 'Arrêts planifiés' }] : []),
    { value: 'technicians', label: 'Techniciens' },
  ]);

  protected readonly state = computed(() => {
    const machine = this.store.machine();
    return machine ? displayState(machine) : { kind: 'machine' as const, value: '' };
  });

  /** Zones de la societe DE LA MACHINE : pour un SUPER_ADMIN, les autres seraient refusees en 400. */
  protected readonly zoneOptions = computed(() => {
    const companyId = this.store.machine()?.companyId;
    return this.store.zones().filter((zone) => !companyId || zone.companyId === companyId);
  });

  /**
   * Sans droit de lecture du personnel, la liste retombe sur les techniciens
   * deja assignes, que la machine porte elle-meme.
   */
  protected readonly technicianRows = computed(() => {
    const machine = this.store.machine();
    if (!machine) return [];
    const assigned = new Set(machine.technicians.map((technician) => technician.id));
    const candidates = this.store
      .technicians()
      .filter((member) => member.companyId === null || member.companyId === machine.companyId);
    const source = candidates.length > 0 ? candidates : machine.technicians;
    return source.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      assigned: assigned.has(member.id),
    }));
  });

  protected readonly pageLabel = computed(() => {
    const page = this.store.timeline();
    if (!page) return '';
    const shown = this.store.filteredEvents().length;
    const range = `${page.skip + 1}–${Math.min(page.skip + page.take, page.total)} sur ${page.total}`;
    return this.store.sensorFilter() === 'ALL'
      ? range
      : `${range} · ${shown} affiché(s) après filtre`;
  });

  constructor() {
    this.store.open(this.id);
  }

  protected selectTab(value: string | number | undefined): void {
    const tab = (value ?? 'general') as ConfigTab;
    this.tab.set(tab);
    this.store.activate(tab);
  }

  protected async assignZone(zoneId: string | null): Promise<void> {
    const machineId = this.store.machineId();
    if (machineId) await this.store.assignZone({ machineId, zoneId: zoneId ?? null });
  }

  protected async createStop(draft: PlannedStopDraft): Promise<void> {
    if (await this.store.createPlannedStop(draft))
      this.stopFormVersion.update((version) => version + 1);
  }

  protected async confirmDeleteStop(stopId: string): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer l’arrêt planifié',
      message:
        'Cette fenêtre ne couvrira plus la machine : une alerte pourra de nouveau s’y déclencher.',
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.deletePlannedStop(stopId);
  }

  protected async confirmUnbind(jetsonId: string): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Détacher le boîtier',
      message:
        'La machine ne recevra plus de mesures tant qu’un boîtier n’y sera pas affecté. Son historique est conservé.',
      confirmLabel: 'Détacher',
    });
    if (confirmed) await this.store.unbindJetson(jetsonId);
  }

  protected async confirmDelete(): Promise<void> {
    const machine = this.store.machine();
    if (!machine) return;
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer la machine',
      message: `« ${machine.name} » sera supprimée définitivement, avec ses événements et ses ordres de réparation.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed && (await this.store.remove(machine.id)))
      await this.router.navigate(['/machines']);
  }
}
