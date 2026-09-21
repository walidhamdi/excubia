import { Injectable, inject } from '@angular/core';
import { MessageService } from 'primeng/api';

/**
 * Facade de notification.
 *
 * Les features signalent une intention ("cette action a echoue"), pas un
 * detail d'implementation PrimeNG. Remplacer le Toast par autre chose ne
 * touchera que cette classe, et les tests n'ont qu'un service a simuler.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly messages = inject(MessageService);

  success(detail: string, summary = 'Succes'): void {
    this.messages.add({ severity: 'success', summary, detail, life: 4000 });
  }

  info(detail: string, summary = 'Information'): void {
    this.messages.add({ severity: 'info', summary, detail, life: 4000 });
  }

  warn(detail: string, summary = 'Attention'): void {
    this.messages.add({ severity: 'warn', summary, detail, life: 6000 });
  }

  error(detail: string, summary = 'Erreur'): void {
    this.messages.add({ severity: 'error', summary, detail, life: 8000 });
  }
}
