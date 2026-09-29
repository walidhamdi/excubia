import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { formatDuration } from '@shared/pipes/duration.pipe';

/**
 * Duree qui avance a l'ecran — la SEULE minuterie de la fiche machine.
 *
 * Isolee dans ce petit composant pour que le battement d'une seconde ne
 * re-rende que ce texte, jamais le panneau qui le contient. Suspendue quand
 * l'onglet est cache : personne ne la lit.
 *
 * `anchor` : instant de reference (ms epoch). `since` affiche le temps ecoule
 * depuis, `until` le temps restant jusqu'a lui (0 une fois depasse).
 */
@Component({
  selector: 'app-live-duration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `{{ text() }}`,
})
export class LiveDuration {
  readonly anchor = input.required<number>();
  readonly mode = input<'since' | 'until'>('since');

  private readonly now = signal(Date.now());

  protected readonly text = computed(() => {
    const deltaMs =
      this.mode() === 'since' ? this.now() - this.anchor() : this.anchor() - this.now();
    return formatDuration(Math.max(0, deltaMs) / 1000);
  });

  constructor() {
    const timer = setInterval(() => {
      if (!document.hidden) this.now.set(Date.now());
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
