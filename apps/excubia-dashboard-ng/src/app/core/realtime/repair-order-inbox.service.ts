import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { EMPTY, Subject, catchError, debounceTime, interval, merge, switchMap } from 'rxjs';
import { AnalyticsApi } from '@domain/analytics/analytics.api';
import { PermissionService } from '@core/permissions/permission.service';
import { selectAuthUser } from '@core/state/auth/auth.selectors';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { UNTAKEN_TICKET_STATUSES } from '@shared/labels';
import { RealtimeService } from './realtime.service';

/** Filet de securite : un evenement socket perdu ne fige pas la pastille. */
const SAFETY_POLL_MS = 60_000;

/**
 * Nombre d'ordres de reparation que personne n'a encore pris en charge
 * (`OPEN` + `REOPENED`) — pastille rouge du menu.
 *
 * Monte avec `repair-order:new` (une panne vient d'ouvrir un ordre), descend
 * avec `repair-order:update` (prise en charge, affectation, cloture). Le
 * compte est toujours RELU au serveur plutot qu'incremente : un evenement
 * rejoue ou perdu ne peut pas faire deriver le chiffre.
 */
@Injectable({ providedIn: 'root' })
export class RepairOrderInbox {
  private readonly api = inject(AnalyticsApi);
  private readonly user = inject(Store).selectSignal(selectAuthUser);
  private readonly activeCompanyId = inject(Store).selectSignal(selectActiveCompanyId);
  private readonly canRead = inject(PermissionService).can('ticket:read');
  private readonly refreshRequests = new Subject<void>();

  private readonly pendingSignal = signal(0);
  readonly pending = this.pendingSignal.asReadonly();

  constructor() {
    const destroyRef = inject(DestroyRef);
    const realtime = inject(RealtimeService);

    // Session, permission ou societe pilotee (SUPER_ADMIN) : le compte change.
    effect(() => {
      this.activeCompanyId();
      if (this.canRead() && this.user()) untracked(() => this.refresh());
      else this.pendingSignal.set(0);
    });

    this.refreshRequests
      .pipe(
        debounceTime(500),
        // Une lecture en echec garde le dernier chiffre connu, sans casser le flux.
        switchMap(() => this.api.openRepairOrderCount(UNTAKEN_TICKET_STATUSES).pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe({ next: (count) => this.pendingSignal.set(count) });

    merge(realtime.on('repair-order:new'), realtime.on('repair-order:update'), interval(SAFETY_POLL_MS))
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        if (typeof document === 'undefined' || !document.hidden) this.refresh();
      });

    const onFocus = () => this.refresh();
    window.addEventListener('focus', onFocus);
    destroyRef.onDestroy(() => window.removeEventListener('focus', onFocus));
  }

  /** A appeler apres une prise en charge locale, pour ne pas attendre le socket. */
  refresh(): void {
    if (this.canRead() && this.user()) this.refreshRequests.next();
  }
}
