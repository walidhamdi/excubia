import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Decimation,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type ChartType,
} from 'chart.js';

/*
 * Enregistrement EXPLICITE et minimal. `p-chart` (PrimeNG) importe
 * `chart.js/auto`, qui embarque tous les controleurs et echelles (~70 kB gz).
 * Ici : lignes et barres, ~40 kB, et seulement dans les chunks paresseux des
 * pages qui affichent un graphique.
 */
Chart.register(
  LineController,
  BarController,
  LineElement,
  BarElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
  Decimation,
);

/** Palette derivee des jetons du theme : suit le mode sombre. */
const PALETTE_VARS = ['--p-primary-color', '--p-orange-500', '--p-green-500', '--p-red-500', '--p-purple-500', '--p-cyan-500'];

export const chartColor = (index: number, element: Element = document.documentElement): string => {
  const style = getComputedStyle(element);
  return style.getPropertyValue(PALETTE_VARS[index % PALETTE_VARS.length] ?? PALETTE_VARS[0]!).trim() || '#3b82f6';
};

/**
 * Graphique Chart.js piloté par signals.
 *
 * `data` change -> mise a jour EN PLACE (`update('none')`, sans animation) :
 * pas de destruction/recreation du canvas, pas d'animation qui consomme du CPU
 * a chaque mesure.
 */
@Component({
  selector: 'app-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      position: relative;
      min-height: 10rem;
    }
    canvas {
      position: absolute;
      inset: 0;
    }
  `,
  template: `<canvas #canvas role="img" [attr.aria-label]="label()"></canvas>`,
})
export class ChartView {
  readonly type = input<ChartType>('line');
  readonly data = input.required<ChartData>();
  readonly options = input<ChartOptions>({});
  readonly label = input('Graphique');

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: Chart | null = null;

  constructor() {
    afterNextRender(() => {
      const text = getComputedStyle(this.canvas().nativeElement).getPropertyValue('--p-text-muted-color').trim();
      const grid = getComputedStyle(this.canvas().nativeElement).getPropertyValue('--p-content-border-color').trim();
      this.chart = new Chart(this.canvas().nativeElement, {
        type: this.type(),
        data: this.data(),
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          // Separateurs francais sur les axes et les infobulles (250 000, pas 250,000).
          locale: 'fr-FR',
          normalized: true,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { color: text, boxWidth: 12 } } },
          scales: {
            x: { ticks: { color: text, maxRotation: 0, autoSkip: true }, grid: { color: grid } },
            y: { ticks: { color: text }, grid: { color: grid }, beginAtZero: true },
          },
          ...this.options(),
        } as ChartOptions,
      });
    });

    effect(() => {
      const data = this.data();
      if (!this.chart) return;
      this.chart.data = data;
      this.chart.update('none');
    });

    inject(DestroyRef).onDestroy(() => this.chart?.destroy());
  }
}
