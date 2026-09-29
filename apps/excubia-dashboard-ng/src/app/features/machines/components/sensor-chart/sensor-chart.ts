import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import type { ChartData, ChartOptions } from 'chart.js';
import { sensorLabel } from '@domain/events/event.model';
import { ChartView, chartColor } from '@shared/ui/chart';
import type { SeriesPoint } from '../../sensor-series';

const TIME = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Unite affichee, pour les capteurs dont on la connait. */
const UNITS: Readonly<Record<string, string>> = {
  CURRENT: 'A',
  TEMPERATURE: '°C',
  HUMIDITY: '%',
  SOUND: 'dB',
};

const OPTIONS: ChartOptions = {
  plugins: { legend: { display: false } },
  elements: { point: { radius: 0 }, line: { borderWidth: 1.5, tension: 0.25 } },
};

/**
 * Courbe d'un capteur — presentationnel.
 *
 * Recoit ses points par reference : le store ne recree le tableau que du
 * capteur qui a recu une mesure, donc seul ce graphique-la se redessine.
 */
@Component({
  selector: 'app-sensor-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartView, DecimalPipe],
  styles: `
    :host {
      display: block;
      padding: 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }
    h3 {
      font-size: 0.875rem;
      margin: 0;
    }
    .value {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    app-chart {
      height: 9rem;
    }
    .waiting {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      text-align: center;
      padding: 2.5rem 0;
    }
  `,
  template: `
    <div class="head">
      <h3>{{ title() }}</h3>
      @if (last(); as point) {
        <span class="value">{{ point.value | number: '1.0-2' }} {{ unit() }}</span>
      }
    </div>
    @if (points().length > 1) {
      <app-chart type="line" [data]="data()" [options]="options" [label]="'Courbe ' + title()" />
    } @else {
      <div class="waiting">En attente de données…</div>
    }
  `,
})
export class SensorChart {
  readonly sensorType = input.required<string>();
  readonly points = input.required<readonly SeriesPoint[]>();
  readonly colorIndex = input(0);

  protected readonly options = OPTIONS;
  protected readonly title = computed(() => sensorLabel(this.sensorType()));
  protected readonly unit = computed(() => UNITS[this.sensorType()] ?? '');
  protected readonly last = computed(() => this.points().at(-1) ?? null);

  protected readonly data = computed<ChartData>(() => {
    const points = this.points();
    const color = chartColor(this.colorIndex());
    return {
      labels: points.map((point) => TIME.format(point.at)),
      datasets: [
        {
          label: this.title(),
          data: points.map((point) => point.value),
          borderColor: color,
          backgroundColor: color,
        },
      ],
    };
  });
}
