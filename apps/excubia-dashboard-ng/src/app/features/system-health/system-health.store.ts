import { DOCUMENT, inject } from '@angular/core';
import { patchState, signalStore, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import {
  EMPTY,
  fromEvent,
  interval,
  map,
  merge,
  pipe,
  startWith,
  switchMap,
  tap,
  distinctUntilChanged,
  skip,
  filter,
} from 'rxjs';
import { SystemHealthApi } from '@domain/system-health/system-health.api';
import type { SystemHealth } from '@domain/system-health/system-health.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { PermissionService } from '@core/permissions/permission.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

/** Cadence de rafraichissement, reprise de la version React. */
export const HEALTH_POLL_MS = 10_000;

/**
 * Sante systeme — seul ecran qui interroge le serveur a intervalle regulier.
 *
 * Le sondage vit dans ce store, fourni par la page : il demarre a l'ouverture
 * et meurt a la fermeture. Il se SUSPEND onglet cache (un ecran que personne
 * ne regarde n'a pas a charger le serveur) et relit une fois au retour.
 */
export const SystemHealthStore = signalStore(
  withState({
    health: null as SystemHealth | null,
    loading: false,
    failure: null as ApiFailure | null,
    /** ms epoch de la derniere reponse. */
    updatedAt: null as number | null,
  }),
  withMethods((store, api = inject(SystemHealthApi), permissions = inject(PermissionService)) => {
    const canReadHeartbeats = permissions.can('machine:read');
    return {
      load: rxMethod<unknown>(
        pipe(
          tap(() => patchState(store, { loading: true })),
          switchMap(() =>
            api.load(canReadHeartbeats()).pipe(
              tapResponse({
                next: (health) =>
                  patchState(store, {
                    health,
                    loading: false,
                    failure: null,
                    updatedAt: Date.now(),
                  }),
                // Les dernieres valeurs connues restent affichees : l'echec
                // d'un sondage ne doit pas vider l'ecran.
                error: (error: unknown) =>
                  patchState(store, { loading: false, failure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      ),
    };
  }),
  withHooks({
    onInit(store) {
      const document = inject(DOCUMENT);
      const visible$ = fromEvent(document, 'visibilitychange').pipe(
        map(() => !document.hidden),
        startWith(!document.hidden),
        distinctUntilChanged(),
      );
      store.load(
        merge(
          // Premier chargement, et a chaque changement de societe pilotee.
          inject(Store).select(selectActiveCompanyId),
          // Retour sur l'onglet : relecture immediate.
          visible$.pipe(skip(1), filter(Boolean)),
          // Sondage, uniquement onglet visible.
          visible$.pipe(switchMap((visible) => (visible ? interval(HEALTH_POLL_MS) : EMPTY))),
        ),
      );
    },
  }),
);
