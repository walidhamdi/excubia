import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe, PercentPipe } from '@angular/common';
import { SelectButtonModule } from 'primeng/selectbutton';
import { FormsModule } from '@angular/forms';
import type { ChartData, ChartOptions } from 'chart.js';
import {
  REASON_SOURCE_LABELS,
  UNOBSERVED,
  type CurrentState,
  type DowntimeSummary,
  type DowntimeWindow,
  type StateSpan,
} from '@domain/downtime/downtime.model';
import { toBreakdown, toTimelineSegments } from '@domain/downtime/downtime.mapper';
import { present } from '@shared/labels';
import { ChartView } from '@shared/ui/chart';
import { StatCard } from '@shared/ui/stat-card';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { DurationPipe, formatDuration } from '@shared/pipes/duration.pipe';
import { LiveDuration } from '../live-duration/live-duration';

/** Jeton de couleur par categorie : la perte de telemetrie en gris, ce n'est pas une panne. */
const CATEGORY_COLOR: Readonly<Record<string, string>> = {
  RUNNING: '--p-green-500',
  IDLE: '--p-amber-500',
  ERROR: '--p-red-500',
  PLANNED_STOP: '--p-indigo-500',
  SLEEP: '--p-purple-500',
  TELEMETRY_LOSS: '--p-surface-500',
  [UNOBSERVED]: '--p-surface-300',
};

const colorVar = (key: string): string => CATEGORY_COLOR[key] ?? '--p-surface-400';

const labelOf = (key: string): string =>
  key === UNOBSERVED ? 'Non observé' : present('state', key).label;

/** Couleur resolue pour le canvas, qui ne lit pas les variables CSS. */
const resolveColor = (key: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(colorVar(key)).trim() || '#94a3b8';

/** Au-dela, la liste des periodes n'est plus lisible ; la bande de temps, elle, les montre toutes. */
const SPAN_ROWS = 50;

/** Options figees a la creation du graphique : une barre horizontale empilee, en % de la fenetre. */
const BREAKDOWN_OPTIONS: ChartOptions = {
  indexAxis: 'y',
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label: (context) =>
          `${context.dataset.label ?? ''} (${Number(context.parsed.x).toFixed(1)} %)`,
      },
    },
  },
  scales: {
    x: { stacked: true, display: false, min: 0, max: 100 },
    y: { stacked: true, display: false },
  },
};

/**
 * Temps d'arret d'une machine, tel que le serveur le mesure — presentationnel.
 *
 * Les DEUX disponibilites sont cote a cote, avec leur denominateur : sans lui,
 * deux pourcentages qui se contredisent ne sont qu'un bug apparent.
 */
@Component({
  selector: 'app-downtime-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    PercentPipe,
    FormsModule,
    SelectButtonModule,
    ChartView,
    StatCard,
    StatusTag,
    EmptyState,
    ErrorState,
    LoadingState,
    DurationPipe,
    LiveDuration,
  ],
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    h2 {
      font-size: 1rem;
      margin: 0;
    }
    .window {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    .current {
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    .micro {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 0.375rem;
    }
    .since {
      font-size: 0.8125rem;
      margin-top: 0.375rem;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
    .breakdown app-chart {
      min-height: 2.75rem;
      height: 2.75rem;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem 1rem;
      margin: 0.5rem 0 1rem;
      font-size: 0.75rem;
    }
    .swatch {
      display: inline-block;
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 2px;
      margin-right: 0.375rem;
      vertical-align: middle;
    }
    .band {
      position: relative;
      height: 1.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-sm);
      overflow: hidden;
      /* Le fond hachure represente le non-observe : un trou reste un trou. */
      background: repeating-linear-gradient(
        45deg,
        var(--p-surface-100),
        var(--p-surface-100) 5px,
        var(--p-surface-200) 5px,
        var(--p-surface-200) 10px
      );
    }
    .band span {
      position: absolute;
      top: 0;
      bottom: 0;
    }
    .band .bound {
      border-top: 2px dashed var(--p-text-color);
    }
    .axis {
      display: flex;
      justify-content: space-between;
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin: 0.25rem 0 1rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.8125rem;
    }
    th,
    td {
      text-align: left;
      padding: 0.375rem 0.5rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    th {
      font-weight: 600;
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .table-wrap {
      max-height: 18rem;
      overflow: auto;
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .reasons {
      display: grid;
      gap: 0.25rem;
      margin-top: 1rem;
    }
    .reason {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.8125rem;
    }
    @media (max-width: 480px) {
      .hide-sm {
        display: none;
      }
    }
  `,
  template: `
    <div class="head">
      <div>
        <h2 id="downtime-title">Temps d'arrêt</h2>
        @if (window(); as w) {
          <div class="window">{{ w.from | date: 'short' }} → {{ w.to | date: 'short' }}</div>
        }
      </div>
      <p-selectbutton
        [options]="ranges"
        [ngModel]="hours()"
        (ngModelChange)="hoursChange.emit($event)"
        optionLabel="label"
        optionValue="hours"
        [allowEmpty]="false"
        size="small"
        ariaLabelledBy="downtime-title"
      />
    </div>

    <div class="tiles">
      <div class="current">
        <div class="micro">État actuel</div>
        @if (currentFailure()) {
          <span class="muted">Indisponible</span>
        } @else if (current(); as state) {
          @if (state.category && state.sinceSec !== null) {
            <app-status-tag kind="state" [value]="state.category" />
            <div class="since">depuis <app-live-duration [anchor]="currentAnchor()" /></div>
          } @else {
            <span
              class="muted"
              title="La machine n'a jamais émis, ou sa période a été refermée sans être rouverte."
            >
              Aucune période ouverte
            </span>
          }
        } @else {
          <span class="muted">…</span>
        }
      </div>
      @if (summary(); as s) {
        <app-stat-card
          label="Dispo. observée"
          [value]="(s.availabilityObserved | percent: '1.1-1') ?? '—'"
          [hint]="'sur ' + (s.measuredSec | duration) + ' mesurées'"
          tone="success"
        />
        <app-stat-card
          label="Dispo. horloge murale"
          [value]="(s.availabilityWallClock | percent: '1.1-1') ?? '—'"
          [hint]="'sur ' + (s.periodSec | duration) + ' de période'"
          tone="warn"
        />
        <app-stat-card
          label="Non observé"
          [value]="s.unobservedSec | duration"
          [hint]="unobservedHint()"
        />
      }
    </div>

    @if (!canRead()) {
      <app-empty-state
        icon="pi pi-lock"
        message="La répartition du temps d'arrêt exige le droit analytique."
      />
    } @else if (loading() && !summary()) {
      <app-loading-state [rows]="3" />
    } @else if (failure(); as f) {
      <app-error-state [message]="f.message" (retry)="retry.emit()" />
    } @else if (summary()) {
      @if (segments().length > 0) {
        <div class="breakdown">
          <div class="micro">Répartition de la période</div>
          <app-chart
            type="bar"
            [data]="chartData()"
            [options]="chartOptions"
            label="Répartition du temps par état"
          />
          <div class="legend">
            @for (segment of legend(); track segment.key) {
              <span>
                <span class="swatch" [style.background]="segment.color" aria-hidden="true"></span>
                {{ segment.label }} <strong>{{ segment.sec | duration }}</strong>
                <span class="muted">· {{ segment.detail }}</span>
              </span>
            }
          </div>
        </div>
      }

      @if (timeline().length === 0) {
        <app-empty-state icon="pi pi-clock" message="Aucune période d'état sur cette fenêtre." />
      } @else {
        <div class="micro">Ligne de temps</div>
        <div class="band" role="img" aria-label="Ligne de temps des états de la machine">
          @for (segment of timeline(); track segment.id) {
            <span
              [class.bound]="segment.closedByRecovery"
              [style.left.%]="segment.leftPct"
              [style.width.%]="segment.widthPct"
              [style.background]="segment.color"
              [title]="segment.title"
            ></span>
          }
        </div>
        @if (window(); as w) {
          <div class="axis">
            <span>{{ w.from | date: 'short' }}</span>
            <span>{{ w.to | date: 'short' }}</span>
          </div>
        }

        <div class="micro">
          Périodes ({{ spanRows().length
          }}{{ spans().length > spanRows().length ? ' sur ' + spans().length : '' }})
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">État</th>
                <th scope="col">Début</th>
                <th scope="col" class="hide-sm">Fin</th>
                <th scope="col">Durée</th>
                <th scope="col" class="hide-sm">Motif</th>
              </tr>
            </thead>
            <tbody>
              @for (row of spanRows(); track row.id) {
                <tr>
                  <td><app-status-tag kind="state" [value]="row.category" /></td>
                  <td class="num">{{ row.startedAt | date: 'dd/MM HH:mm:ss' }}</td>
                  <td class="num hide-sm">
                    @if (row.endedAt !== null) {
                      {{ row.endedAt | date: 'dd/MM HH:mm:ss' }}
                    } @else {
                      en cours
                    }
                  </td>
                  <td
                    class="num"
                    [title]="
                      row.closedByRecovery ? 'Borne haute : période refermée au redémarrage' : ''
                    "
                  >
                    {{ row.durationSec | duration }}{{ row.closedByRecovery ? ' *' : '' }}
                  </td>
                  <td class="hide-sm">{{ row.reason }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (reasons().length > 0) {
        <div class="reasons">
          <div class="micro">Motifs d'arrêt</div>
          @for (reason of reasons(); track reason.key) {
            <div class="reason">
              <span>{{ reason.label }}</span>
              <span class="num"
                ><strong>{{ reason.sec | duration }}</strong> · {{ reason.spans }} pér.</span
              >
            </div>
          }
          <div class="muted">
            « Non élucidé » : le motif a été cherché et n'existe pas — à distinguer d'un motif pas
            encore renseigné.
          </div>
        </div>
      }
    }
  `,
})
export class DowntimePanel {
  readonly hours = input.required<number>();
  readonly window = input<DowntimeWindow | null>(null);
  readonly summary = input<DowntimeSummary | null>(null);
  readonly spans = input<readonly StateSpan[]>([]);
  readonly current = input<CurrentState | null>(null);
  readonly loading = input(false);
  readonly failure = input<{ readonly message: string } | null>(null);
  readonly currentFailure = input<{ readonly message: string } | null>(null);
  readonly canRead = input(true);

  readonly hoursChange = output<number>();
  readonly retry = output<void>();

  protected readonly ranges = [
    { label: '24 h', hours: 24 },
    { label: '7 j', hours: 168 },
    { label: '30 j', hours: 720 },
  ];

  protected readonly chartOptions = BREAKDOWN_OPTIONS;

  /** Le compteur repart du chiffre SERVEUR : l'horloge du navigateur peut deriver. */
  protected readonly currentAnchor = computed(() => {
    const state = this.current();
    return state && state.sinceSec !== null ? state.receivedAt - state.sinceSec * 1000 : Date.now();
  });

  protected readonly segments = computed(() => {
    const summary = this.summary();
    return summary ? toBreakdown(summary) : [];
  });

  protected readonly legend = computed(() =>
    this.segments().map((segment) => ({
      ...segment,
      label: labelOf(segment.key),
      color: `var(${colorVar(segment.key)})`,
      detail: `${segment.pct.toFixed(1)} %${segment.spans === null ? '' : ` · ${segment.spans} pér.`}`,
    })),
  );

  protected readonly chartData = computed<ChartData>(() => ({
    labels: ['Période'],
    datasets: this.segments().map((segment) => ({
      label: `${labelOf(segment.key)} — ${formatDuration(segment.sec)}`,
      data: [segment.pct],
      backgroundColor: resolveColor(segment.key),
      borderWidth: 0,
      barPercentage: 1,
      categoryPercentage: 1,
    })),
  }));

  protected readonly timeline = computed(() => {
    const window = this.window();
    if (!window) return [];
    return toTimelineSegments(this.spans(), window, Date.now()).map((segment) => ({
      ...segment,
      color: `var(${colorVar(segment.category)})`,
      title: `${labelOf(segment.category)} — ${formatDuration(segment.durationSec)}${
        segment.closedByRecovery ? ' (borne haute : période refermée au redémarrage)' : ''
      }`,
    }));
  });

  protected readonly spanRows = computed(() => {
    const window = this.window();
    const now = Date.now();
    return this.spans()
      .slice(0, SPAN_ROWS)
      .map((span) => {
        const start = window ? Math.max(span.startedAt, window.from) : span.startedAt;
        const end = span.endedAt ?? now;
        return {
          ...span,
          durationSec: Math.max(0, (end - start) / 1000),
          reason:
            span.reasonCode ??
            (span.reasonSource
              ? (REASON_SOURCE_LABELS[span.reasonSource] ?? span.reasonSource)
              : '—'),
        };
      });
  });

  protected readonly reasons = computed(() =>
    (this.summary()?.byReason ?? []).map((reason, index) => ({
      key: `${reason.reasonSource ?? 'x'}|${reason.reasonCode ?? 'x'}|${index}`,
      label: `${reason.reasonSource ? (REASON_SOURCE_LABELS[reason.reasonSource] ?? reason.reasonSource) : 'Sans motif'}${
        reason.reasonCode ? ' · ' + reason.reasonCode : ''
      }`,
      sec: reason.sec,
      spans: reason.spans,
    })),
  );

  protected readonly unobservedHint = computed(() => {
    const summary = this.summary();
    return summary && summary.periodSec > 0
      ? `${Math.round((summary.unobservedSec / summary.periodSec) * 100)} % de la période`
      : null;
  });
}
