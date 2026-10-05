import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { PermissionService } from '@core/permissions/permission.service';
import { TourService } from '@core/tour/tour.service';
import { sensorLabel } from '@domain/events/event.model';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { MachineCard } from '../../components/machine-card/machine-card';
import { SleepBanner } from '../../components/sleep-banner/sleep-banner';
import { DashboardAnalytics } from '../../components/dashboard-analytics/dashboard-analytics';
import { buildDashboardTourSteps } from '../../dashboard-tour.steps';
import { ANALYTICS_WINDOW_DAYS, DashboardStore } from '../../dashboard.store';

const RECENT_EVENTS = 8;
const DASHBOARD_TOUR_ID = 'dashboard';

/**
 * Tableau de bord — vue d'ensemble en temps reel.
 *
 * Machines, mesures et releves viennent de `LiveMachinesStore` (une mise a
 * jour par seconde au plus, rien onglet cache) ; la page ne les recharge
 * jamais elle-meme. Le reste (ordres, resume analytique) passe par
 * `DashboardStore`, detruit avec la page.
 */
@Component({
  selector: 'app-dashboard-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    ButtonModule,
    PageHeader,
    StatCard,
    StatusTag,
    EmptyState,
    ErrorState,
    LoadingState,
    RelativeTimePipe,
    MachineCard,
    SleepBanner,
    DashboardAnalytics,
  ],
  providers: [DashboardStore],
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .machines {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 1rem;
      margin-bottom: 1.25rem;
    }
    section.panel {
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      min-width: 0;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }
    h2 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0;
    }
    .panel-head a,
    .section-title a {
      font-size: 0.75rem;
      color: var(--p-primary-color);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      padding: 0.375rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
    li:last-child {
      border-bottom: 0;
    }
    .grow {
      flex: 1;
      min-width: 0;
    }
    .strong {
      font-weight: 600;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .ellipsis {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .section-title {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin: 0 0 0.75rem;
    }
    .section-title h2 {
      text-transform: uppercase;
      letter-spacing: 0.04em;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    <app-page-header title="Tableau de bord" subtitle="Vue d'ensemble en temps réel">
      <p-button
        label="Visite guidée"
        icon="pi pi-compass"
        severity="secondary"
        [outlined]="true"
        size="small"
        (onClick)="startTour()"
      />
    </app-page-header>

    <div class="stats" data-tour="stats">
      <app-stat-card label="Machines" [value]="machineCount()" />
      <app-stat-card
        label="Ordres ouverts"
        [value]="canReadOrders() ? (store.openOrders() ?? '—') : '—'"
        [tone]="(store.openOrders() ?? 0) > 0 ? 'warn' : 'neutral'"
      />
      <app-stat-card
        label="Relevés récents"
        [value]="live.recentEvents().length"
        hint="reçus en direct"
      />
      <app-stat-card
        label="En défaut"
        [value]="errorCount()"
        [tone]="errorCount() > 0 ? 'danger' : 'neutral'"
      />
    </div>

    @if (sleeping().length) {
      <app-sleep-banner data-tour="sleep-banner" [machines]="sleeping()" />
    }

    @if (live.failure() && !live.loaded()) {
      <app-error-state [message]="live.failure()!.message" (retry)="live.reload()" />
    } @else if (!live.loaded()) {
      <app-loading-state [rows]="4" />
    } @else {
      <div class="machines" data-tour="machines">
        @for (card of cards(); track card.machine.id) {
          <app-machine-card
            [machine]="card.machine"
            [current]="card.current()"
            [currentSeries]="card.currentSeries()"
            [vibration]="card.vibration()"
            [vibrationSeries]="card.vibrationSeries()"
          />
        } @empty {
          <app-empty-state icon="pi pi-cog" message="Aucune machine déclarée pour cette société." />
        }
      </div>
    }

    <div class="columns">
      @if (canReadOrders()) {
        <section class="panel" aria-labelledby="orders-title" data-tour="orders">
          <div class="panel-head">
            <h2 id="orders-title">Ordres de réparation par machine</h2>
            <a routerLink="/repair-orders">Tous les ordres</a>
          </div>
          @if (store.ordersFailure() && !store.digest()) {
            <app-error-state
              [message]="store.ordersFailure()!.message"
              (retry)="store.loadOrders(null)"
            />
          } @else if (store.digest(); as digest) {
            <ul>
              @for (row of digest.rows; track row.machineId) {
                <li>
                  <div class="grow">
                    <div class="strong ellipsis">{{ row.machineName }}</div>
                    <div class="muted ellipsis">
                      @if (row.latestErrorCode) {
                        #{{ row.latestErrorCode }}
                      }
                      {{ row.latestPreview ?? 'Sans description' }}
                    </div>
                  </div>
                  <span class="muted num"
                    >{{ row.count }} ordre(s) · {{ row.latestAt | relativeTime }}</span
                  >
                  <app-status-tag kind="priority" [value]="row.highestPriority" />
                </li>
              } @empty {
                <app-empty-state icon="pi pi-wrench" message="Aucun ordre de réparation." />
              }
            </ul>
          } @else {
            <app-loading-state [rows]="3" />
          }
        </section>
      }

      <section class="panel" aria-labelledby="events-title" data-tour="events">
        <div class="panel-head">
          <h2 id="events-title">Relevés récents</h2>
        </div>
        <ul>
          @for (event of recentEvents(); track event.id) {
            <li>
              <span class="grow strong ellipsis">{{ event.machineName }}</span>
              <span class="muted">{{ event.sensor }}</span>
              <span class="num">{{
                event.value === null ? (event.state ?? '—') : (event.value | number: '1.0-2')
              }}</span>
              <span class="muted num">{{ event.at | date: 'HH:mm:ss' }}</span>
            </li>
          } @empty {
            <app-empty-state
              icon="pi pi-wave-pulse"
              message="Aucun relevé reçu depuis l'ouverture de la page."
            />
          }
        </ul>
      </section>
    </div>

    @if (canReadAnalytics()) {
      <section data-tour="analytics">
        <div class="section-title">
          <h2>Analytique — {{ windowDays }} derniers jours</h2>
        </div>
        @defer (on viewport) {
          <app-dashboard-analytics
            [kpis]="store.kpis()"
            [ml]="store.ml()"
            [failureMessage]="store.kpisFailure()?.message ?? null"
            (shown)="store.requestAnalytics()"
            (retry)="store.loadKpis(null)"
          />
        } @placeholder {
          <app-loading-state [rows]="3" />
        }
      </section>
    }
  `,
})
export class DashboardPage {
  protected readonly store = inject(DashboardStore);
  protected readonly live = inject(LiveMachinesStore);
  private readonly permissions = inject(PermissionService);
  private readonly tour = inject(TourService);
  protected readonly canReadOrders = this.permissions.can('ticket:read');
  protected readonly canReadAnalytics = this.permissions.can('analytics:read');
  protected readonly windowDays = ANALYTICS_WINDOW_DAYS;

  private readonly injector = inject(Injector);
  private autoStartChecked = false;

  constructor() {
    this.live.ensureLoaded();

    // Visite automatique apres connexion : attend que les cartes machines
    // soient rendues (ou l'echec affiche), sinon l'etape "Parc" serait ecartee.
    effect(() => {
      const ready = this.live.loaded() || !!this.live.failure();
      if (!ready || this.autoStartChecked) return;
      this.autoStartChecked = true;
      if (untracked(() => this.tour.consumeAutoStart(DASHBOARD_TOUR_ID))) {
        afterNextRender(() => this.startTour(), { injector: this.injector });
      }
    });
  }

  protected startTour(): void {
    void this.tour.start(DASHBOARD_TOUR_ID, buildDashboardTourSteps());
  }

  protected readonly machineCount = computed(() => this.live.machines().length);
  protected readonly errorCount = computed(() => this.live.stateCounts()['ERROR'] ?? 0);
  protected readonly sleeping = computed(() =>
    this.live.machines().filter((m) => m.sleep !== null),
  );

  /**
   * Une entree par machine, avec les signaux memoises du store temps reel.
   * La liste ne change qu'avec le parc ; les mesures, elles, sont lues carte
   * par carte dans le template.
   */
  protected readonly cards = computed(() =>
    this.live.machines().map((machine) => ({
      machine,
      current: this.live.latest(machine.id, 'CURRENT'),
      currentSeries: this.live.seriesOf(machine.id, 'CURRENT'),
      vibration: this.live.latest(machine.id, 'VIBRATION'),
      vibrationSeries: this.live.seriesOf(machine.id, 'VIBRATION'),
    })),
  );

  protected readonly recentEvents = computed(() => {
    const byId = this.live.byId();
    return this.live
      .recentEvents()
      .slice(0, RECENT_EVENTS)
      .map((event) => ({
        id: event.id,
        machineName: event.machineName ?? byId[event.machineId]?.name ?? 'Machine inconnue',
        sensor: sensorLabel(event.sensorType),
        value: event.value,
        state: event.state,
        at: event.at,
      }));
  });
}
