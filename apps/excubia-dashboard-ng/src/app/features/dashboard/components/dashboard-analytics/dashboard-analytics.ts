import { ChangeDetectionStrategy, Component, OnInit, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { ChartData, ChartOptions } from 'chart.js';
import type { AnalyticsKpis } from '@domain/analytics/analytics.model';
import type { MlHealth } from '@domain/ml/ml.model';
import { formatRate } from '@domain/ml/ml.mapper';
import { ChartView, chartColor } from '@shared/ui/chart';
import { StatCard } from '@shared/ui/stat-card';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { MinutesPipe } from '@shared/pipes/duration.pipe';
import { MlModelHealth } from '../ml-model-health/ml-model-health';

/** Jours affiches sur la courbe : au-dela, un tableau de bord devient un rapport. */
const CHART_DAYS = 14;

/**
 * Resume analytique 30 jours.
 *
 * Il lit le MEME endpoint que la page Analytique : recalculer le MTTR ici a
 * partir des listes chargees produirait deux definitions qui divergeraient.
 *
 * Rendu dans un `@defer (on viewport)` : `shown` previent la page qu'il est a
 * l'ecran, et c'est alors seulement que les donnees sont demandees — et que le
 * chunk Chart.js est telecharge.
 */
@Component({
  selector: 'app-dashboard-analytics',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    RouterLink,
    ChartView,
    StatCard,
    EmptyState,
    ErrorState,
    LoadingState,
    MinutesPipe,
    MlModelHealth,
  ],
  styles: `
    :host {
      display: block;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.75rem;
      margin-bottom: 0.75rem;
    }
    .panel {
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      margin-bottom: 0.75rem;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.5rem;
    }
    h3 {
      font-size: 0.875rem;
      font-weight: 600;
      margin: 0;
    }
    .facts {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
      align-items: center;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .facts b {
      color: var(--p-text-color);
      font-variant-numeric: tabular-nums;
    }
    a {
      color: var(--p-primary-color);
      font-weight: 600;
      white-space: nowrap;
    }
    app-chart {
      height: 9rem;
    }
  `,
  template: `
    @if (failureMessage(); as message) {
      <app-error-state
        [message]="'Indicateurs indisponibles : ' + message"
        (retry)="retry.emit()"
      />
    } @else if (kpis(); as k) {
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
        />
        <app-stat-card data-tour="kpi-alerts" label="Alertes" [value]="k.summary.totalAlerts" />
        @if (ml(); as m) {
          <app-stat-card
            data-tour="kpi-ml"
            label="Modèle ML · taux d'alerte"
            [value]="mlRate()"
            [hint]="m.calibration.hint"
            [tone]="mlTone()"
          />
        }
      </div>

      <div class="panel" data-tour="alerts-chart">
        <div class="panel-head">
          <h3>Alertes par jour ({{ chartDays }} derniers jours)</h3>
          <div class="facts" data-tour="alerts-facts">
            <span
              >Ordres : <b>{{ k.summary.totalRepairOrders }}</b></span
            >
            <span
              >Ouverts : <b>{{ k.summary.openRepairOrders }}</b></span
            >
            <span
              >Incohérences : <b>{{ k.summary.inconsistencies }}</b></span
            >
            <a routerLink="/analytics">Voir tout le détail →</a>
          </div>
        </div>
        @if (chart(); as data) {
          <app-chart type="line" [data]="data" [options]="chartOptions" label="Alertes par jour" />
        } @else {
          <app-empty-state
            icon="pi pi-chart-line"
            message="Pas assez de jours mesurés pour tracer une tendance."
          />
        }
      </div>

      @if (ml(); as m) {
        <app-ml-model-health data-tour="ml-health" [health]="m" />
      }
    } @else {
      <app-loading-state [rows]="3" />
    }
  `,
})
export class DashboardAnalytics implements OnInit {
  readonly kpis = input<AnalyticsKpis | null>(null);
  readonly ml = input<MlHealth | null>(null);
  readonly failureMessage = input<string | null>(null);
  readonly shown = output<void>();
  readonly retry = output<void>();

  protected readonly chartDays = CHART_DAYS;
  protected readonly chartOptions: ChartOptions = { plugins: { legend: { display: false } } };

  protected readonly mlRate = computed(() => formatRate(this.ml()?.calibration.rate ?? null));
  protected readonly mlTone = computed(() => this.ml()?.calibration.tone ?? 'neutral');

  protected readonly chart = computed<ChartData | null>(() => {
    const days = (this.kpis()?.alertsByDay ?? []).slice(-CHART_DAYS);
    if (days.length < 2) return null;
    const color = chartColor(0);
    return {
      labels: days.map((d) => d.day.slice(5)),
      datasets: [
        {
          label: 'Alertes',
          data: days.map((d) => d.count),
          borderColor: color,
          backgroundColor: color,
          pointRadius: 2,
          tension: 0.3,
        },
      ],
    };
  });

  ngOnInit(): void {
    this.shown.emit();
  }
}
