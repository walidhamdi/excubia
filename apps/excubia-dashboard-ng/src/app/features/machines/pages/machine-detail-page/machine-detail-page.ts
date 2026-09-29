import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { present } from '@shared/labels';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { formatDuration } from '@shared/pipes/duration.pipe';
import { DowntimePanel } from '../../components/downtime-panel/downtime-panel';
import { SleepBanner } from '../../components/sleep-banner/sleep-banner';
import { SensorChart } from '../../components/sensor-chart/sensor-chart';
import { CameraGrid } from '../../components/camera-grid/camera-grid';
import { EventList } from '../../components/event-list/event-list';
import { OrderList } from '../../components/order-list/order-list';
import { displayState } from '../../machine-display';
import { MachineDetailStore } from '../../machine-detail.store';

/**
 * Fiche d'une machine — CONTENEUR.
 *
 * Tout ce qui bouge (etat, veille, boitier, courbes) vient de
 * `LiveMachinesStore` via `MachineDetailStore` ; les blocs lourds (courbes,
 * cameras) ne sont crees qu'a leur arrivee a l'ecran (`@defer`).
 */
@Component({
  selector: 'app-machine-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonModule,
    TagModule,
    TooltipModule,
    PageHeader,
    StatCard,
    StatusTag,
    EmptyState,
    ErrorState,
    LoadingState,
    RelativeTimePipe,
    DowntimePanel,
    SleepBanner,
    SensorChart,
    CameraGrid,
    EventList,
    OrderList,
  ],
  providers: [MachineDetailStore],
  styles: `
    .stack {
      display: grid;
      gap: 1rem;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      gap: 0.75rem;
    }
    .card {
      padding: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      min-width: 0;
    }
    .card h2 {
      font-size: 1rem;
      margin: 0 0 0.75rem;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    .card-head h2 {
      margin: 0;
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 1rem;
    }
    .charts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
      gap: 0.75rem;
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.375rem 1rem;
      margin: 0;
      font-size: 0.8125rem;
    }
    dt {
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
      word-break: break-all;
    }
    .mono {
      font-family: ui-monospace, monospace;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
  `,
  template: `
    @if (machine(); as m) {
      <app-page-header [title]="m.name" [subtitle]="subtitle()">
        <p-button
          label="Retour"
          icon="pi pi-arrow-left"
          severity="secondary"
          [text]="true"
          routerLink="/machines"
        />
        @if (jetsonDashboardUrl(); as url) {
          <a
            class="p-button p-button-secondary p-button-outlined p-button-sm"
            [href]="url"
            target="_blank"
            rel="noopener"
          >
            <i class="pi pi-external-link" aria-hidden="true"></i>&nbsp;Tableau du boîtier
          </a>
        }
        <p-button
          label="Configurer"
          icon="pi pi-sliders-h"
          severity="secondary"
          [outlined]="true"
          routerLink="config"
        />
        @if (showReset()) {
          <p-button
            label="Réinitialiser / Acquitter"
            icon="pi pi-check"
            severity="danger"
            [loading]="store.saving()"
            (onClick)="confirmReset()"
            pTooltip="L'état suit les lectures : si le capteur émet encore la panne, elle réapparaît."
          />
        }
      </app-page-header>

      <div class="stack">
        @if (m.sleep) {
          <app-sleep-banner
            [sleep]="m.sleep"
            [canAct]="canSleep()"
            [saving]="store.saving()"
            (wake)="store.wake()"
            (extend)="store.extendSleep($event)"
          />
        }

        <div class="stats">
          <div class="card">
            <div class="muted">État mesuré</div>
            <div style="margin-top: 0.375rem">
              <app-status-tag [kind]="state().kind" [value]="state().value" />
            </div>
          </div>
          <app-stat-card
            label="Ordres ouverts"
            [value]="canReadTickets() ? store.openOrders().length : '—'"
            [tone]="store.openOrders().length > 0 ? 'warn' : 'success'"
          />
          <app-stat-card
            label="Arrêt mesuré"
            [value]="stopped()"
            [hint]="stoppedHint()"
            [tone]="(store.summary()?.stoppedSec ?? 0) > 3600 ? 'danger' : 'neutral'"
          />
          <app-stat-card label="Apprentissage" [value]="learningLabel()" />
        </div>

        <div class="columns">
          <section class="card" aria-labelledby="jetson-title">
            <h2 id="jetson-title">Boîtier</h2>
            @if (m.jetson; as jetson) {
              <dl>
                <dt>Libellé</dt>
                <dd>{{ jetson.label }}</dd>
                <dt>Présence</dt>
                <dd>
                  <p-tag
                    [value]="jetson.online ? 'En ligne' : 'Hors ligne'"
                    [severity]="jetson.online ? 'success' : 'secondary'"
                  />
                </dd>
                <dt>Adresse IP</dt>
                <dd class="mono">{{ jetson.lastKnownIp ?? '—' }}</dd>
                <dt>Dernier signe de vie</dt>
                <dd>{{ jetson.lastSeenAt | relativeTime }}</dd>
                <dt>Matricule</dt>
                <dd class="mono">{{ jetson.matricule }}</dd>
              </dl>
            } @else {
              <app-empty-state
                icon="pi pi-microchip"
                message="Aucun boîtier branché : la machine ne remonte aucune mesure."
              />
            }
          </section>

          <section class="card" aria-labelledby="orders-title">
            <h2 id="orders-title">Ordres de réparation ouverts</h2>
            @if (!canReadTickets()) {
              <app-empty-state icon="pi pi-lock" message="Consultation des ordres non autorisée." />
            } @else if (store.ordersLoading()) {
              <app-loading-state [rows]="2" />
            } @else if (store.ordersFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.open(id())" />
            } @else {
              <app-order-list
                [orders]="store.openOrders()"
                emptyMessage="Aucun ordre ouvert sur cette machine."
              />
            }
          </section>
        </div>

        <section class="card">
          <app-downtime-panel
            [hours]="store.hours()"
            [window]="store.window()"
            [summary]="store.summary()"
            [spans]="store.spans()"
            [current]="store.current()"
            [loading]="store.downtimeLoading()"
            [failure]="store.downtimeFailure()"
            [currentFailure]="store.currentFailure()"
            [canRead]="canReadAnalytics()"
            (hoursChange)="store.setHours($event)"
            (retry)="store.reloadDowntime()"
          />
        </section>

        <section class="card" aria-labelledby="sensors-title">
          <h2 id="sensors-title">Capteurs en direct</h2>
          @defer (on viewport) {
            <div class="charts">
              @for (type of store.sensorTypes(); track type; let index = $index) {
                <app-sensor-chart
                  [sensorType]="type"
                  [points]="store.series()[type] ?? []"
                  [colorIndex]="index"
                />
              }
            </div>
          } @placeholder {
            <app-loading-state [rows]="3" />
          }
        </section>

        <div class="columns">
          <section class="card" aria-labelledby="events-title">
            <div class="card-head">
              <h2 id="events-title">Événements récents</h2>
              <p-button
                icon="pi pi-refresh"
                severity="secondary"
                [text]="true"
                size="small"
                ariaLabel="Recharger les événements"
                (onClick)="store.reloadEvents()"
              />
            </div>
            @if (store.eventsFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.reloadEvents()" />
            } @else if (store.eventsLoading() && store.recentEvents().length === 0) {
              <app-loading-state [rows]="4" />
            } @else {
              <app-event-list
                [events]="store.recentEvents()"
                emptyMessage="Aucun relevé pour cette machine."
              />
            }
          </section>

          @if (m.jetson?.lastKnownIp) {
            <section class="card" aria-labelledby="cameras-title">
              <h2 id="cameras-title">Caméras</h2>
              @if (store.cameraHost()) {
                @defer (on viewport) {
                  @if (store.cameras(); as cameras) {
                    <app-camera-grid [cameras]="cameras" [failed]="store.camerasFailure()" />
                  } @else {
                    <app-loading-state [rows]="2" />
                  }
                } @placeholder {
                  <app-loading-state [rows]="2" />
                }
              } @else {
                <app-empty-state
                  icon="pi pi-video"
                  message="Flux caméra disponible sur le réseau local."
                />
              }
            </section>
          }
        </div>
      </div>
    } @else if (store.missing()) {
      <app-page-header title="Machine" />
      <app-empty-state
        icon="pi pi-search"
        message="Machine introuvable, ou hors de votre périmètre."
      >
        <div style="margin-top: 1rem">
          <p-button label="Retour aux machines" routerLink="/machines" />
        </div>
      </app-empty-state>
    } @else if (store.machineFailure(); as failure) {
      <app-page-header title="Machine" />
      <app-error-state [message]="failure.message" (retry)="store.open(id())" />
    } @else {
      <app-page-header title="Machine" />
      <app-loading-state [rows]="6" />
    }
  `,
})
export class MachineDetailPage {
  /** Parametre de route `:id` (liaison d'inputs du routeur). */
  readonly id = input.required<string>();

  protected readonly store = inject(MachineDetailStore);
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canReset = this.permissions.can('machine:reset');
  protected readonly canSleep = this.permissions.can('machine:sleep');
  protected readonly canReadTickets = this.permissions.can('ticket:read');
  protected readonly canReadAnalytics = this.permissions.can('analytics:read');

  protected readonly machine = this.store.machine;

  protected readonly state = computed(() => {
    const machine = this.machine();
    return machine ? displayState(machine) : { kind: 'machine' as const, value: '' };
  });

  protected readonly subtitle = computed(() => {
    const m = this.machine();
    if (!m) return null;
    return [
      m.brand || '—',
      m.type || '—',
      m.zone?.name ?? 'Sans zone',
      `Ligne ${m.line ?? '—'}`,
    ].join(' · ');
  });

  protected readonly showReset = computed(() => {
    const m = this.machine();
    return this.canReset() && !!m && (m.status === 'ERROR' || m.state?.category === 'ERROR');
  });

  /** Le tableau de bord du boitier n'est joignable que depuis le reseau local, donc en http. */
  protected readonly jetsonDashboardUrl = computed(() => {
    const host = this.store.cameraHost();
    return host ? `http://${host}:8080` : null;
  });

  protected readonly stopped = computed(() => {
    const summary = this.store.summary();
    return summary ? formatDuration(summary.stoppedSec) : '—';
  });

  protected readonly stoppedHint = computed(() => {
    const summary = this.store.summary();
    const ratio = summary?.availabilityObserved;
    return ratio === null || ratio === undefined
      ? `sur ${this.store.hours() === 24 ? '24 h' : this.store.hours() / 24 + ' j'}`
      : `Dispo. observée ${(ratio * 100).toFixed(1).replace('.', ',')} %`;
  });

  protected readonly learningLabel = computed(() => {
    const machine = this.machine();
    return machine ? present('learning', machine.learningMode).label : '—';
  });

  constructor() {
    this.store.open(this.id);
  }

  protected async confirmReset(): Promise<void> {
    const name = this.machine()?.name ?? '';
    const confirmed = await this.passwordConfirm.ask({
      title: 'Acquitter l’état d’erreur',
      message: `L'état d'erreur affiché de « ${name} » sera effacé. Si le capteur émet encore la panne, elle réapparaîtra à la lecture suivante.`,
      confirmLabel: 'Acquitter',
    });
    if (confirmed) await this.store.reset();
  }
}
