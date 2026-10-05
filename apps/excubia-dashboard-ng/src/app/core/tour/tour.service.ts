import { Injectable } from '@angular/core';
import { driver, type Config, type DriveStep } from 'driver.js';

const STORAGE_PREFIX = 'excubia:tour-seen:';

/**
 * Visite guidee generique (driver.js) : chaque page fournit son propre jeu
 * d'etapes (`data-tour="..."` dans le template) et un identifiant stable.
 * Le service ne connait rien du contenu des pages, seulement comment le
 * presenter et se souvenir de ce qui a deja ete vu.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly baseConfig: Config = {
    showProgress: true,
    allowClose: true,
    overlayOpacity: 0.55,
    stagePadding: 6,
    nextBtnText: 'Suivant',
    prevBtnText: 'Précédent',
    doneBtnText: 'Terminer',
    progressText: '{{current}} / {{total}}',
  };

  /** Lance la visite ; ne liste que les etapes dont l'element existe et est visible. */
  start(tourId: string, steps: DriveStep[]): void {
    const visibleSteps = steps.filter((step) => {
      const selector = typeof step.element === 'string' ? step.element : null;
      if (!selector) return true;
      const el = document.querySelector<HTMLElement>(selector);
      return !!el && el.offsetParent !== null;
    });
    if (!visibleSteps.length) return;

    driver({ ...this.baseConfig, steps: visibleSteps }).drive();
    this.markSeen(tourId);
  }

  /** Lance la visite une seule fois par navigateur (ex. au premier passage sur la page). */
  startOnce(tourId: string, steps: DriveStep[]): void {
    if (this.hasSeen(tourId)) return;
    this.start(tourId, steps);
  }

  hasSeen(tourId: string): boolean {
    try {
      return localStorage.getItem(STORAGE_PREFIX + tourId) === '1';
    } catch {
      return false;
    }
  }

  private markSeen(tourId: string): void {
    try {
      localStorage.setItem(STORAGE_PREFIX + tourId, '1');
    } catch {
      // stockage indisponible (navigation privee) — la visite rejouera, sans consequence
    }
  }
}
