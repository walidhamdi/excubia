import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ChartData } from 'chart.js';
import { ChartView, chartColor } from '@shared/ui/chart';
import { sensorLabel } from '@domain/events/event.model';
import type { SensorSnapshot } from '@domain/repair-orders/repair-order.model';

interface SeriesChart {
  readonly sensorType: string;
  readonly title: string;
  readonly data: ChartData;
}

const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Courbes des releves captures a l'ouverture de l'ordre — un graphique par
 * capteur, leurs unites n'ayant rien de commun. Isole dans son composant pour
 * etre charge en `@defer` : chart.js n'entre dans le bundle qu'a l'affichage.
 */
@Component({
  selector: 'app-sensor-snapshot-charts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartView],
  styles: `
    :host {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
      gap: 0.75rem;
    }
    figure {
      margin: 0;
      padding: 0.5rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    figcaption {
      font-size: 0.75rem;
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    app-chart {
      height: 10rem;
    }
  `,
  template: `
    @for (chart of charts(); track chart.sensorType) {
      <figure>
        <figcaption>{{ chart.title }}</figcaption>
        <app-chart type="line" [data]="chart.data" [label]="chart.title" />
      </figure>
    }
  `,
})
export class SensorSnapshotCharts {
  readonly snapshot = input.required<SensorSnapshot>();

  protected readonly charts = computed<readonly SeriesChart[]>(() =>
    this.snapshot().series.map((series, index) => {
      const color = chartColor(index);
      const title = `${sensorLabel(series.sensorType)} avant l'ouverture`;
      return {
        sensorType: series.sensorType,
        title,
        data: {
          labels: series.points.map((point) => TIME.format(point.at)),
          datasets: [
            {
              label: sensorLabel(series.sensorType),
              data: series.points.map((point) => point.value),
              borderColor: color,
              backgroundColor: color,
              pointRadius: 2,
              borderWidth: 1.5,
              tension: 0.2,
            },
          ],
        },
      };
    }),
  );
}
