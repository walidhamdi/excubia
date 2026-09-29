import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { Subject, debounceTime } from 'rxjs';
import { toParams } from '@core/http/http-context';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { selectAuthUser } from '@core/state/auth/auth.selectors';
import { RealtimeService } from './realtime.service';

interface ValidationNewPayload {
  readonly id: string;
  readonly question?: string;
  readonly targetUserIds?: readonly string[];
  readonly machine?: { readonly name?: string } | null;
}

/**
 * Nombre de demandes de validation qui attendent MA reponse — pastille de
 * l'en-tete.
 *
 * Le serveur diffuse `validation:new` a toute la societe avec la liste des
 * destinataires : le filtrage par utilisateur est a la charge du client. Une
 * demande qui ne me vise pas ne change ni la pastille ni les notifications.
 */
@Injectable({ providedIn: 'root' })
export class ValidationInbox {
  private readonly http = inject(HttpClient);
  private readonly notifications = inject(NotificationService);
  private readonly user = inject(Store).selectSignal(selectAuthUser);
  private readonly canRead = inject(PermissionService).can('validation:read');
  private readonly refreshRequests = new Subject<void>();

  private readonly pendingSignal = signal(0);
  readonly pending = this.pendingSignal.asReadonly();

  constructor() {
    const destroyRef = inject(DestroyRef);
    const realtime = inject(RealtimeService);

    effect(() => {
      if (this.canRead() && this.user()) untracked(() => this.refresh());
      else this.pendingSignal.set(0);
    });

    this.refreshRequests.pipe(debounceTime(500), takeUntilDestroyed(destroyRef)).subscribe(() => this.fetch());

    realtime
      .on<ValidationNewPayload>('validation:new')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((request) => {
        const me = this.user()?.id;
        if (!me || !this.canRead() || !request.targetUserIds?.includes(me)) return;
        this.pendingSignal.update((n) => n + 1);
        this.notifications.info(
          request.question ?? 'Une nouvelle demande attend votre réponse.',
          request.machine?.name ? `Validation — ${request.machine.name}` : 'Validation demandée',
        );
      });

    realtime
      .on<unknown>('validation:answered')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.refresh());
  }

  /** A appeler apres avoir repondu localement, pour ne pas attendre le socket. */
  refresh(): void {
    this.refreshRequests.next();
  }

  private fetch(): void {
    if (!this.canRead()) return;
    this.http
      .get<readonly unknown[]>('/validation-requests', { params: toParams({ assignedToMe: true, pending: true }) })
      .subscribe({ next: (list) => this.pendingSignal.set(list.length), error: () => undefined });
  }
}
