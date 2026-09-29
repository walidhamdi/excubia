import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import type { ChartData, ChartOptions } from 'chart.js';
import { TagModule } from 'primeng/tag';
import type { MlHealth } from '@domain/ml/ml.model';
import { formatRate } from '@domain/ml/ml.mapper';
import { ChartView, chartColor } from '@shared/ui/chart';
import { EmptyState } from '@shared/ui/state-views';

const score = (value: number | null): string =>
  value === null ? '—' : value.toFixed(4).replace('.', ',');

/**
 * Sante du modele ML.
 *
 * Aucune « precision » globale : le chiffre flatteur (exactitude hors ligne)
 * est fait de vrais negatifs. On montre la calibration, la distribution des
 * scores autour du seuil, et les episodes etiquetes AVEC leurs limites — la
 * mise en garde du serveur est toujours affichee.
 */
@Component({
  selector: 'app-ml-model-health',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, TagModule, ChartView, EmptyState],
  styles: `
    :host {
      display: block;
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    .head {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
      margin-bottom: 0.75rem;
    }
    h3 {
      font-size: 0.875rem;
      font-weight: 600;
      margin: 0;
    }
    h4 {
      font-size: 0.8125rem;
      font-weight: 600;
      margin: 0.75rem 0 0.5rem;
    }
    .tags {
      display: flex;
      gap: 0.375rem;
      flex-wrap: wrap;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
      gap: 0.75rem;
      margin: 0;
    }
    dt {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0.125rem 0 0;
      font-weight: 700;
      font-size: 1rem;
      font-variant-numeric: tabular-nums;
    }
    .tone-success {
      color: var(--p-green-600);
    }
    .tone-warn {
      color: var(--p-orange-500);
    }
    .tone-danger {
      color: var(--p-red-500);
    }
    .note {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin: 0.5rem 0 0;
    }
    .caveat {
      font-size: 0.75rem;
      line-height: 1.5;
      padding: 0.5rem 0.75rem;
      margin-top: 0.75rem;
      border-left: 3px solid var(--p-orange-400);
      background: var(--p-content-hover-background);
    }
    .warn {
      color: var(--p-orange-500);
    }
    app-chart {
      height: 11rem;
    }
    ul {
      margin: 0;
      padding-left: 1rem;
      font-size: 0.75rem;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      font-size: 0.75rem;
      padding: 0.25rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
  `,
  template: `
    @let h = health();
    <div class="head">
      <h3>Santé du modèle ML</h3>
      <div class="tags">
        <!-- Mode RENDU par le serveur, jamais suppose. -->
        <p-tag
          [severity]="h.active ? 'warn' : 'info'"
          [value]="h.active ? 'Actif — ouvre des ordres' : 'Ombre — n’ouvre rien'"
        />
        @if (h.model) {
          <p-tag severity="secondary" [value]="h.model.version" />
          @if (h.model.trainedOn && h.model.trainedOn !== 'real') {
            <p-tag severity="warn" [value]="trainedOnLabel()" />
          }
        }
        @if (!h.sidecarReachable) {
          <p-tag severity="danger" value="Sidecar injoignable" />
        }
      </div>
    </div>

    @if (!h.enabled) {
      <p class="note warn">
        Le scoring ML est désactivé. Les chiffres ci-dessous portent sur ce qui a été enregistré
        avant l'arrêt.
      </p>
    }

    <dl>
      <div>
        <dt>Fenêtres scorées</dt>
        <dd>{{ h.main?.scoredWindows ?? 0 | number }}</dd>
      </div>
      <div>
        <dt>Taux d'alerte</dt>
        <dd [class]="'tone-' + h.calibration.tone">{{ rate() }}</dd>
      </div>
      <div>
        <dt>Budget visé</dt>
        <dd>{{ expected() }}</dd>
      </div>
      <div>
        <dt>Seuil</dt>
        <dd>{{ threshold() }}</dd>
      </div>
      <div>
        <dt>Couverture</dt>
        <dd>{{ coverage() }}</dd>
      </div>
    </dl>
    @if (h.coverage.unscoredWindows > 0) {
      <p class="note">
        {{ h.coverage.unscoredWindows | number }} fenêtre(s) écrite(s) sans score (sidecar
        injoignable).
        @if (h.coverage.bootstrapWindows > 0) {
          {{ h.coverage.bootstrapWindows | number }} en amorçage, sans référence encore.
        }
      </p>
    }

    <h4>Épisodes étiquetés par un humain</h4>
    @if (h.episodes.labelled === 0) {
      <p class="note">
        {{
          h.episodes.pending > 0
            ? h.episodes.pending +
              ' épisode(s) attendent une réponse — sans étiquette, ni rappel ni précision ne sont mesurables.'
            : 'Aucun épisode étiqueté sur la période — sans étiquette, ni rappel ni précision ne sont mesurables.'
        }}
      </p>
    } @else {
      @if (h.episodes.rule.labelled > 0) {
        <p class="note">Ouverts par le détecteur à seuils — indépendants du modèle</p>
        <dl>
          <div>
            <dt>Défauts réels vus par le modèle</dt>
            <dd>{{ h.episodes.rule.detectedByModel }} / {{ h.episodes.rule.realFaults }}</dd>
          </div>
          <div>
            <dt>Avance médiane</dt>
            <dd>{{ leadTime() }}</dd>
          </div>
          <div>
            <dt>Aussi en alerte sur fausses alertes</dt>
            <dd>
              {{ h.episodes.rule.falseAlarmsAlsoFlagged }} / {{ h.episodes.rule.falseAlarms }}
            </dd>
          </div>
        </dl>
      }
      @if (h.episodes.model.labelled > 0) {
        <p class="note">Ouverts par le modèle — retour direct sur ses propres alertes</p>
        <dl>
          <div>
            <dt>Précision</dt>
            <dd>{{ precision() }}</dd>
          </div>
          <div>
            <dt>Défauts réels confirmés</dt>
            <dd>{{ h.episodes.model.realFaults }}</dd>
          </div>
          <div>
            <dt>Fausses alertes</dt>
            <dd>{{ h.episodes.model.falseAlarms }}</dd>
          </div>
        </dl>
      }
    }
    <p class="caveat">
      <strong>Non calculable : {{ notComputable() }}.</strong> {{ h.episodes.caveat }}
    </p>

    <h4>Distribution des scores{{ h.main?.modelVersion ? ' — ' + h.main?.modelVersion : '' }}</h4>
    @if (histogram(); as chart) {
      <app-chart
        type="bar"
        [data]="chart"
        [options]="histogramOptions"
        label="Distribution des scores d'anomalie, seuil en rouge"
      />
      <p class="note">
        p50 {{ p50() }} · p90 {{ p90() }} · p99 {{ p99() }} · max {{ max() }} — barre rouge :
        tranche du seuil.
      </p>
    } @else {
      <app-empty-state
        icon="pi pi-chart-bar"
        message="Pas assez de fenêtres scorées pour tracer une distribution."
      />
    }

    @if (h.versions.length > 1) {
      <h4>Par version</h4>
      @for (v of h.versions; track v.modelVersion) {
        <div class="row">
          <span>{{ v.modelVersion ?? 'Sans version (sidecar injoignable)' }}</span>
          <span>{{ v.scoredWindows | number }} fenêtres · {{ v.alerts | number }} alertes</span>
        </div>
      }
    }

    @if (h.model?.measuredDetection?.length) {
      <h4>Détection mesurée hors ligne</h4>
      <p class="note">
        Épisodes construits à la main sur données synthétiques — ce n'est PAS un rappel.
      </p>
      <ul>
        @for (d of h.model!.measuredDetection; track d.name) {
          <li>
            <strong>{{ d.name }}</strong> — {{ d.result }}
          </li>
        }
      </ul>
    }
  `,
})
export class MlModelHealth {
  readonly health = input.required<MlHealth>();

  protected readonly rate = computed(() => formatRate(this.health().calibration.rate));
  protected readonly expected = computed(() => formatRate(this.health().calibration.expected, 1));
  protected readonly coverage = computed(() => formatRate(this.health().coverage.scoredRate, 1));
  protected readonly threshold = computed(() =>
    score(this.health().main?.threshold ?? this.health().model?.threshold ?? null),
  );
  protected readonly precision = computed(() => formatRate(this.health().episodes.model.precision));
  protected readonly notComputable = computed(() =>
    this.health().episodes.notComputable.join(', '),
  );
  protected readonly leadTime = computed(() => {
    const lead = this.health().episodes.rule.medianLeadTimeMin;
    return lead === null ? '—' : `${Math.round(lead)} min`;
  });
  protected readonly p50 = computed(() => score(this.health().main?.p50 ?? null));
  protected readonly p90 = computed(() => score(this.health().main?.p90 ?? null));
  protected readonly p99 = computed(() => score(this.health().main?.p99 ?? null));
  protected readonly max = computed(() => score(this.health().main?.max ?? null));
  protected readonly trainedOnLabel = computed(() => {
    const trainedOn = this.health().model?.trainedOn;
    return `Entraîné sur données ${trainedOn === 'synthetic' ? 'synthétiques' : trainedOn}`;
  });

  protected readonly histogramOptions: ChartOptions = { plugins: { legend: { display: false } } };

  /** Tranche contenant le seuil en rouge : le seuil vient de la MEME version que les barres. */
  protected readonly histogram = computed<ChartData | null>(() => {
    const main = this.health().main;
    const buckets = main?.buckets ?? [];
    if (buckets.length < 2) return null;
    const threshold = main?.threshold ?? null;
    const base = chartColor(0);
    const alert = chartColor(3);
    return {
      labels: buckets.map((b) => b.from.toFixed(2)),
      datasets: [
        {
          label: 'Fenêtres',
          data: buckets.map((b) => b.count),
          backgroundColor: buckets.map((b, i) =>
            threshold !== null &&
            threshold >= b.from &&
            (threshold < b.to || i === buckets.length - 1)
              ? alert
              : base,
          ),
        },
      ],
    };
  });
}
