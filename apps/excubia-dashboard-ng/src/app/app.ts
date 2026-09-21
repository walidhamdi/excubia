import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/**
 * Racine applicative : uniquement un point de montage pour le routeur.
 *
 * Toute la chrome (navigation, barre superieure, notifications) vit dans le
 * Shell, monte par la route authentifiee — de sorte que l'ecran de connexion
 * n'herite pas d'un cadre qui n'a pas de sens pour lui.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {}
