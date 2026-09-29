import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';

const FORMAT = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Horloge de l'en-tete, a la minute.
 *
 * Isolee dans son propre composant, cadencee sur le changement de minute :
 * elle ne re-rend qu'elle-meme, une fois par minute. (Le tableau de bord React
 * re-rendait TOUTE l'application chaque seconde pour son horloge.)
 */
@Component({
  selector: 'app-clock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `,
  template: `<time>{{ now() }}</time>`,
})
export class Clock {
  protected readonly now = signal(FORMAT.format(new Date()));

  constructor() {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      this.now.set(FORMAT.format(new Date()));
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }
}
