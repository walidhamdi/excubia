import { ErrorHandler, Injectable, inject, isDevMode } from '@angular/core';
import { NotificationService } from './notification.service';

/**
 * Dernier filet.
 *
 * Une exception non rattrapee laisse sinon l'utilisateur devant une interface
 * figee sans explication. On l'informe, et on ne conserve la trace complete
 * qu'en developpement — en production elle irait vers un collecteur.
 */
@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly notifications = inject(NotificationService);

  handleError(error: unknown): void {
    if (isDevMode()) console.error('[GlobalErrorHandler]', error);
    this.notifications.error("Une erreur inattendue s'est produite.");
  }
}
