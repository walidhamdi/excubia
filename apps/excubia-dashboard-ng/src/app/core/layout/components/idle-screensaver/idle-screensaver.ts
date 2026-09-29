import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';

/** Delai d'inactivite avant l'ecran de veille (comportement du dashboard React). */
const IDLE_MS = 30_000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Ecran de veille des postes d'atelier.
 *
 * Contrairement a la version React, la page reste MONTEE sous le voile : rien
 * n'est recharge au reveil, aucune saisie n'est perdue. Pas de minuterie par
 * evenement : un seul `setTimeout`, re-arme au plus une fois par seconde.
 */
@Component({
  selector: 'app-idle-screensaver',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .veil {
      position: fixed;
      inset: 0;
      z-index: 5000;
      display: grid;
      place-items: center;
      background: #0b1220;
      color: #94a3b8;
      cursor: none;
    }
    .brand {
      font-weight: 700;
      letter-spacing: 0.3em;
      font-size: 2rem;
      color: #38bdf8;
      text-align: center;
    }
    .hint {
      font-size: 0.75rem;
      letter-spacing: 0.14em;
      margin-top: 0.5rem;
    }
  `,
  template: `
    @if (idle()) {
      <div class="veil" aria-hidden="true">
        <div>
          <div class="brand">EXCUBIA</div>
          <div class="hint">TOUCHEZ POUR REPRENDRE</div>
        </div>
      </div>
    }
  `,
})
export class IdleScreensaver {
  protected readonly idle = signal(false);

  constructor() {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastArm = 0;

    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        // Un dialogue ouvert = une saisie en cours : on ne la masque pas.
        if (document.querySelector('.p-dialog-mask')) arm();
        else this.idle.set(true);
      }, IDLE_MS);
    };
    const onActivity = () => {
      if (this.idle()) this.idle.set(false);
      const now = Date.now();
      if (now - lastArm < 1000) return;
      lastArm = now;
      arm();
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true, capture: true });
    arm();

    inject(DestroyRef).onDestroy(() => {
      if (timer) clearTimeout(timer);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity, { capture: true });
    });
  }
}
