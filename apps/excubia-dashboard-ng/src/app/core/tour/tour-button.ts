import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { DriveStep } from 'driver.js';
import { TourService } from './tour.service';

/**
 * Bouton "Visite guidee" d'une page, a projeter dans `<app-page-header>`.
 *
 * Gere aussi le demarrage automatique : des que `ready` est vrai (donnees de la
 * page chargees, sinon les etapes visant des elements absents seraient
 * ecartees), la visite demarre si c'est le premier passage sur cette page
 * depuis la connexion et que l'utilisateur ne l'a pas ecartee.
 *
 * `prepare` (optionnel) s'execute avant chaque demarrage : charger un bloc
 * differe, attendre un rendu... Le bouton affiche un indicateur pendant ce temps.
 *
 *   <app-tour-button tourId="machines" [steps]="tourSteps" [ready]="store.loaded()" />
 */
@Component({
  selector: 'app-tour-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule],
  template: `
    <p-button
      label="Visite guidée"
      icon="pi pi-compass"
      severity="secondary"
      [outlined]="true"
      size="small"
      [loading]="preparing()"
      (onClick)="start()"
    />
  `,
})
export class TourButton {
  /** Identifiant stable : cle du choix "J'ai compris" de l'utilisateur. */
  readonly tourId = input.required<string>();
  /** Construit les etapes au moment du demarrage. */
  readonly steps = input.required<() => DriveStep[]>();
  /** Vrai quand la page est prete a etre visitee (declenche le demarrage automatique). */
  readonly ready = input(true);
  readonly prepare = input<(() => Promise<void>) | null>(null);

  private readonly tour = inject(TourService);
  private readonly injector = inject(Injector);
  protected readonly preparing = signal(false);
  private autoStartChecked = false;

  constructor() {
    effect(() => {
      if (!this.ready() || this.autoStartChecked) return;
      this.autoStartChecked = true;
      if (untracked(() => this.tour.consumeAutoStart(this.tourId()))) {
        afterNextRender(() => void this.start(), { injector: this.injector });
      }
    });
  }

  async start(): Promise<void> {
    if (this.preparing()) return;
    const prepare = this.prepare();
    if (prepare) {
      this.preparing.set(true);
      try {
        await prepare();
      } finally {
        this.preparing.set(false);
      }
    }
    await this.tour.start(this.tourId(), this.steps()());
  }
}

/** Resout `true` des que `ready()` est vrai, `false` a l'expiration du delai. */
export const waitFor = (ready: () => boolean, timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const poll = (): void => {
      if (ready()) resolve(true);
      else if (Date.now() >= deadline) resolve(false);
      else setTimeout(poll, 100);
    };
    poll();
  });
