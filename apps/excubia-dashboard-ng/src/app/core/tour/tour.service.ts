import { Injectable, inject } from '@angular/core';
import type { Config, DriveStep, PopoverDOM } from 'driver.js';
import { AuthFacade } from '@core/state/auth/auth.facade';

const STORAGE_PREFIX = 'excubia:tour-dismissed:';
const DISMISS_LABEL = "J'ai compris, ne plus afficher";

/**
 * Visite guidee generique (driver.js) : chaque page fournit son propre jeu
 * d'etapes (`data-tour="..."` dans le template) et un identifiant stable.
 * Le service ne connait rien du contenu des pages, seulement comment le
 * presenter et se souvenir du choix de l'utilisateur.
 *
 * Demarrage automatique : arme a chaque connexion (`armAutoStart`, appele par
 * l'effect de redirection apres login — pas a la restauration de session),
 * consomme par la page concernee. Il se repete a chaque connexion tant que
 * l'utilisateur n'a pas coche "J'ai compris" ; fermer ou terminer la visite
 * ne suffit pas. Ce choix est memorise par navigateur ET par utilisateur.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly auth = inject(AuthFacade);
  private autoStartArmed = false;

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

  /** A appeler juste apres une connexion reussie. */
  armAutoStart(): void {
    this.autoStartArmed = true;
  }

  /** Vrai une seule fois apres la connexion, et seulement si la visite n'a pas ete ecartee. */
  consumeAutoStart(tourId: string): boolean {
    if (!this.autoStartArmed) return false;
    this.autoStartArmed = false;
    return !this.isDismissed(tourId);
  }

  isDismissed(tourId: string): boolean {
    const key = this.storageKey(tourId);
    if (!key) return false;
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  setDismissed(tourId: string, dismissed: boolean): void {
    const key = this.storageKey(tourId);
    if (!key) return;
    try {
      if (dismissed) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // stockage indisponible (navigation privee) — la visite rejouera, sans consequence
    }
  }

  /**
   * Lance la visite ; ne liste que les etapes dont l'element existe et est visible.
   * driver.js est charge a la demande : ce service est injecte par les effects
   * d'auth (bundle initial), la librairie n'a pas a y figurer.
   */
  async start(tourId: string, steps: DriveStep[]): Promise<void> {
    const visibleSteps = steps.filter((step) => {
      const selector = typeof step.element === 'string' ? step.element : null;
      if (!selector) return true;
      const el = document.querySelector<HTMLElement>(selector);
      return !!el && el.offsetParent !== null;
    });
    if (!visibleSteps.length) return;

    const { driver } = await import('driver.js');
    driver({
      ...this.baseConfig,
      steps: visibleSteps,
      onPopoverRender: (popover) => this.renderDismissToggle(tourId, popover),
    }).drive();
  }

  /**
   * Case "J'ai compris" injectee a chaque etape (driver.js reconstruit le
   * popover a chaque fois) ; enregistree des le clic, pour qu'une fermeture
   * par la croix ou Echap apres l'avoir cochee soit bien prise en compte.
   */
  private renderDismissToggle(tourId: string, popover: PopoverDOM): void {
    const label = document.createElement('label');
    label.className = 'tour-dismiss';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.isDismissed(tourId);
    checkbox.addEventListener('change', () => this.setDismissed(tourId, checkbox.checked));
    label.append(checkbox, DISMISS_LABEL);
    popover.footer.before(label);
  }

  private storageKey(tourId: string): string | null {
    const userId = this.auth.user()?.id;
    return userId ? `${STORAGE_PREFIX}${tourId}:${userId}` : null;
  }
}
