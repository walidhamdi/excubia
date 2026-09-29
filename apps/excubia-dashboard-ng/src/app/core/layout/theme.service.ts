import { Injectable, effect, signal } from '@angular/core';

const STORAGE_KEY = 'excubia.theme';
type Theme = 'light' | 'dark';

const readStored = (): Theme | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
};

/**
 * Theme clair / sombre. Preference de l'utilisateur si elle existe, sinon
 * celle du systeme. Applique via la classe `.app-dark` que le preset PrimeNG
 * surveille (`darkModeSelector`) : toutes les couleurs derivent des memes jetons.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly themeSignal = signal<Theme>(
    readStored() ?? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  readonly theme = this.themeSignal.asReadonly();

  constructor() {
    effect(() => document.documentElement.classList.toggle('app-dark', this.themeSignal() === 'dark'));
  }

  toggle(): void {
    const next: Theme = this.themeSignal() === 'dark' ? 'light' : 'dark';
    this.themeSignal.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* stockage indisponible : le choix vaut pour la session */
    }
  }
}
