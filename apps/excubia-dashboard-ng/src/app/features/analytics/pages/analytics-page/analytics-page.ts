import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import type { ChartData, ChartOptions } from 'chart.js';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { TourButton, waitFor } from '@core/tour/tour-button';
import { NotificationService } from '@core/errors/notification.service';
import { PERIOD_LABELS } from '@domain/analytics/analytics-period';
import { sensorLabel } from '@domain/events/event.model';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { ChartView, chartColor } from '@shared/ui/chart';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { MinutesPipe } from '@shared/pipes/duration.pipe';
import { exportCsv } from '@shared/export/csv-export';
import { exportPdf } from '@shared/export/pdf-export';
import { present } from '@shared/labels';
import {
  AnalyticsFiltersBar,
  type FilterChange,
} from '../../components/analytics-filters/analytics-filters';
import { MachineKpiTable, TechnicianKpiTable } from '../../components/kpi-tables/kpi-tables';
import { AnalyticsStore } from '../../analytics.store';
import { buildCsvSheets, buildPdfSections, type ExportContext } from '../../analytics-export';
import { buildAnalyticsTourSteps } from '../../analytics-tour.steps';

const TABLES_WAIT_MS = 5_000;

const NO_LEGEND: ChartOptions = { plugins: { legend: { display: false } } };
const DATE = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const barData = (labels: string[], data: number[], label: string, color: string): ChartData => ({
  labels,
  datasets: [{ label, data, backgroundColor: color, borderRadius: 3, maxBarThickness: 28 }],
});

/**
 * Analytique : KPI, series par jour, performance par machine et par
 * technicien, exports PDF et tableur.
 *
 * Tout derive d'un seul appel (`GET /analytics/kpis`) : la page ne recalcule
 * aucun indicateur, pour qu'il n'en existe qu'une definition — celle du
 * serveur, partagee avec le tableau de bord.
 */
@Component({
  selector: 'app-analytics-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    ButtonModule,
    MessageModule,
    TourButton,
    PageHeader,
    StatCard,
    ChartView,
    EmptyState,
    ErrorState,
    LoadingState,
    MinutesPipe,
    AnalyticsFiltersBar,
    MachineKpiTable,
    TechnicianKpiTable,
  ],
  providers: [AnalyticsStore],
  styles: `
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .charts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
      gap: 1rem;
      margin-bottom: 1rem;
    }
    section {
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      min-width: 0;
    }
    section.wide {
      margin-bottom: 1rem;
    }
    h2 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0 0 0.75rem;
    }
    app-chart {
      height: 13rem;
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Analytique" [subtitle]="subtitle()">
      <app-tour-button
        tourId="analytics"
        [steps]="tourSteps"
        [ready]="!!store.kpis() || !!store.failure()"
        [prepare]="prepareTour"
      />
      <p-button
        data-tour="export-pdf"
        label="PDF"
        icon="pi pi-file-pdf"
        severity="secondary"
        [outlined]="true"
        [disabled]="!store.kpis()"
        [loading]="exporting()"
        (onClick)="exportToPdf()"
      />
      <p-button
        data-tour="export-csv"
        label="Excel (CSV)"
        icon="pi pi-file-excel"
        severity="secondary"
        [outlined]="true"
        [disabled]="!store.kpis()"
        (onClick)="exportToCsv()"
      />
      <p-button
        data-tour="refresh"
        icon="pi pi-refresh"
        severity="secondary"
        [outlined]="true"
        ariaLabel="Rafraîchir les indicateurs"
        [loading]="store.loading()"
        (onClick)="store.load(null)"
      />
    </app-page-header>

    <app-analytics-filters
      [filters]="store.filters()"
      [zoneOptions]="store.zoneOptions()"
      [machineOptions]="store.machineOptions()"
      [userOptions]="userOptions()"
      [hasEntityFilter]="store.hasEntityFilter()"
      (changed)="onFilter($event)"
      (cleared)="store.clearEntityFilters()"
    />

    @if (store.failure() && store.kpis()) {
      <p-message severity="warn" [text]="'Actualisation en échec : ' + store.failure()!.message" />
    }

    @if (store.kpis(); as k) {
      <div class="kpis">
        <app-stat-card
          data-tour="kpi-downtime"
          label="Temps d'arrêt"
          [value]="k.summary.downtimeMinutes | minutes"
          [tone]="k.summary.downtimeMinutes > 480 ? 'danger' : 'neutral'"
        />
        <app-stat-card
          data-tour="kpi-mttr"
          label="MTTR moyen"
          [value]="k.summary.mttrMinutes | minutes"
          [tone]="k.summary.mttrMinutes > 30 ? 'warn' : 'neutral'"
        />
        <app-stat-card
          data-tour="kpi-mtbf"
          label="MTBF moyen"
          [value]="(k.summary.mtbfDays | number: '1.0-1') + ' j'"
          [tone]="k.summary.mtbfDays > 0 && k.summary.mtbfDays < 2 ? 'danger' : 'neutral'"
        />
        <app-stat-card data-tour="kpi-alerts" label="Alertes" [value]="k.summary.totalAlerts" />
        <app-stat-card data-tour="kpi-orders" label="Ordres créés" [value]="k.summary.totalRepairOrders" />
        <app-stat-card
          data-tour="kpi-open"
          label="Ordres ouverts"
          [value]="k.summary.openRepairOrders"
          [tone]="k.summary.openRepairOrders > 0 ? 'warn' : 'success'"
        />
        <app-stat-card data-tour="kpi-resolved" label="Ordres résolus" [value]="k.summary.resolvedRepairOrders" />
        <app-stat-card
          data-tour="kpi-inconsistencies"
          label="Incohérences"
          [value]="k.summary.inconsistencies"
          [tone]="k.summary.inconsistencies > 0 ? 'danger' : 'success'"
        />
      </div>

      <div class="charts">
        <section aria-labelledby="alerts-day-title" data-tour="chart-alerts-day">
          <h2 id="alerts-day-title">Alertes par jour</h2>
          @if (alertsByDay(); as data) {
            <app-chart
              #alertsChart
              type="bar"
              [data]="data"
              [options]="noLegend"
              label="Alertes par jour"
            />
          } @else {
            <app-empty-state message="Aucune alerte sur la période." />
          }
        </section>
        <section aria-labelledby="downtime-day-title" data-tour="chart-downtime-day">
          <h2 id="downtime-day-title">Temps d'arrêt par jour (min)</h2>
          @if (downtimeByDay(); as data) {
            <app-chart
              #downtimeChart
              type="bar"
              [data]="data"
              [options]="noLegend"
              label="Temps d'arrêt par jour, en minutes"
            />
          } @else {
            <app-empty-state message="Aucun ordre résolu sur la période." />
          }
        </section>
      </div>

      <section class="wide" aria-labelledby="alerts-type-title" data-tour="chart-alerts-type">
        <h2 id="alerts-type-title">Alertes par type de capteur</h2>
        @if (alertsByType(); as data) {
          <app-chart
            #typeChart
            type="bar"
            [data]="data"
            [options]="noLegend"
            label="Alertes par type de capteur"
          />
        } @else {
          <app-empty-state message="Aucune alerte sur la période." />
        }
      </section>

      <!-- La visite guidee demande les tableaux avant d'arriver jusqu'ici. -->
      @defer (on viewport; when tablesRequested()) {
        <section class="wide" aria-labelledby="machines-title" data-tour="machine-table">
          <h2 id="machines-title">Performance par machine</h2>
          <app-machine-kpi-table [machines]="k.machines" />
        </section>
        <section class="wide" aria-labelledby="techs-title" data-tour="tech-table">
          <h2 id="techs-title">Performance par technicien</h2>
          <app-technician-kpi-table [technicians]="k.technicians" />
        </section>
      } @placeholder {
        <app-loading-state [rows]="4" />
      }
    } @else if (store.failure()) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load(null)" />
    } @else {
      <app-loading-state [rows]="6" />
    }
  `,
})
export class AnalyticsPage {
  protected readonly store = inject(AnalyticsStore);
  private readonly tenant = inject(TenantFacade);
  private readonly notifications = inject(NotificationService);

  protected readonly noLegend = NO_LEGEND;
  protected readonly exporting = signal(false);
  protected readonly tourSteps = buildAnalyticsTourSteps;
  /** Force le bloc differe des tableaux (sinon charge a l'arrivee dans la vue). */
  protected readonly tablesRequested = signal(false);

  /** Les tableaux sont differes : la visite les fait charger avant de demarrer. */
  protected readonly prepareTour = async (): Promise<void> => {
    if (!this.store.kpis()) return;
    this.tablesRequested.set(true);
    await waitFor(() => !!document.querySelector('[data-tour="tech-table"]'), TABLES_WAIT_MS);
  };

  private readonly alertsChart = viewChild('alertsChart', { read: ElementRef });
  private readonly downtimeChart = viewChild('downtimeChart', { read: ElementRef });
  private readonly typeChart = viewChild('typeChart', { read: ElementRef });

  protected readonly userOptions = computed(() =>
    this.store.users().map((u) => ({ label: u.name, value: u.id })),
  );

  private readonly periodLabel = computed(() => {
    const { period, customFrom, customTo } = this.store.filters();
    if (period !== 'custom') return PERIOD_LABELS[period];
    const from = customFrom ? DATE.format(customFrom) : 'le début';
    const to = customTo ? DATE.format(customTo) : "aujourd'hui";
    return `Du ${from} au ${to}`;
  });

  protected readonly subtitle = computed(
    () => `${this.tenant.activeCompanyName() ?? 'Toutes les sociétés'} · ${this.periodLabel()}`,
  );

  protected readonly alertsByDay = computed(() => {
    const days = this.store.kpis()?.alertsByDay ?? [];
    return days.length
      ? barData(
          days.map((d) => d.day.slice(5)),
          days.map((d) => d.count),
          'Alertes',
          chartColor(0),
        )
      : null;
  });

  protected readonly downtimeByDay = computed(() => {
    const days = this.store.kpis()?.downtimeByDay ?? [];
    return days.length
      ? barData(
          days.map((d) => d.day.slice(5)),
          days.map((d) => d.minutes),
          'Minutes',
          chartColor(1),
        )
      : null;
  });

  protected readonly alertsByType = computed(() => {
    const types = this.store.kpis()?.alertsByType ?? [];
    return types.length
      ? barData(
          types.map((t) => sensorLabel(t.sensorType)),
          types.map((t) => t.count),
          'Alertes',
          chartColor(4),
        )
      : null;
  });

  protected onFilter(change: FilterChange): void {
    this.store.setFilter(change.key, change.value);
  }

  protected async exportToPdf(): Promise<void> {
    const kpis = this.store.kpis();
    if (!kpis || this.exporting()) return;
    this.exporting.set(true);
    try {
      await exportPdf(
        this.fileName(),
        'Rapport analytique',
        buildPdfSections(kpis, this.exportContext(), {
          alertsByDay: this.chartImage(this.alertsChart()),
          downtimeByDay: this.chartImage(this.downtimeChart()),
          alertsByType: this.chartImage(this.typeChart()),
        }),
      );
    } catch {
      this.notifications.error("L'export PDF a échoué.");
    } finally {
      this.exporting.set(false);
    }
  }

  protected exportToCsv(): void {
    const kpis = this.store.kpis();
    if (kpis) exportCsv(this.fileName(), buildCsvSheets(kpis, this.exportContext()));
  }

  private fileName(): string {
    return `excubia-analytique-${new Date().toISOString().slice(0, 10)}`;
  }

  /** Filtres actifs, libelles tels qu'a l'ecran. */
  private exportContext(): ExportContext {
    const f = this.store.filters();
    const machine = this.store.machineOptions().find((m) => m.value === f.machineId);
    const user = this.store.users().find((u) => u.id === f.userId);
    return {
      companyName: this.tenant.activeCompanyName() ?? 'Toutes les sociétés',
      periodLabel: this.periodLabel(),
      filters: [
        ...(f.zone ? [{ label: 'Zone', value: f.zone }] : []),
        ...(f.machineId ? [{ label: 'Machine', value: machine?.label ?? f.machineId }] : []),
        ...(f.userId ? [{ label: 'Technicien', value: user?.name ?? f.userId }] : []),
        ...(f.priority
          ? [{ label: 'Priorité', value: present('priority', f.priority).label }]
          : []),
      ],
    };
  }

  /**
   * Image PNG d'un graphique affiche. Le canvas est transparent : on le
   * recompose sur fond blanc, sinon le PDF l'imprimerait sur du noir.
   */
  private chartImage(host: ElementRef<HTMLElement> | undefined): string | null {
    const canvas = host?.nativeElement.querySelector('canvas');
    if (!canvas || !canvas.width || !canvas.height) return null;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, copy.width, copy.height);
    context.drawImage(canvas, 0, 0);
    return copy.toDataURL('image/png');
  }
}
