import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Mini-courbe SVG, sans bibliotheque ni canvas : une carte machine par
 * machine, il en faut des dizaines a l'ecran. Un `<polyline>` recalcule
 * seulement quand la serie change.
 */
@Component({
  selector: 'app-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
  `,
  template: `
    <svg [attr.viewBox]="'0 0 100 ' + height()" preserveAspectRatio="none" role="img" [attr.aria-label]="label()">
      @if (threshold() !== null) {
        <line x1="0" x2="100" [attr.y1]="thresholdY()" [attr.y2]="thresholdY()" class="threshold"
          stroke="var(--p-red-400)" stroke-dasharray="2 2" stroke-width="0.6" vector-effect="non-scaling-stroke" />
      }
      <polyline [attr.points]="points()" fill="none" [attr.stroke]="color()" stroke-width="1.5"
        vector-effect="non-scaling-stroke" stroke-linejoin="round" />
    </svg>
  `,
})
export class Sparkline {
  readonly values = input.required<readonly number[]>();
  readonly color = input('var(--p-primary-color)');
  readonly threshold = input<number | null>(null);
  readonly height = input(30);
  readonly label = input('Tendance');

  private readonly max = computed(() => Math.max(...this.values(), this.threshold() ?? 0, 1e-9));

  protected readonly points = computed(() => {
    const values = this.values();
    if (values.length < 2) return '';
    const h = this.height();
    const max = this.max();
    return values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(h - (v / max) * h).toFixed(2)}`).join(' ');
  });

  protected readonly thresholdY = computed(() => {
    const t = this.threshold();
    return t === null ? 0 : this.height() - (t / this.max()) * this.height();
  });
}
