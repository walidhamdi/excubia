import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, updateEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { pipe, switchMap, tap } from 'rxjs';
import { ZoneApiService } from '@domain/zones/zone-api.service';
import type { CreateZoneCommand, RenameZoneCommand, Zone } from '@domain/zones/zone.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

/**
 * Etat de la page Zones — MODELE DE REFERENCE des stores de feature.
 *
 * - `signalStore` fourni par le COMPOSANT de page (`providers: [ZonesStore]`) :
 *   cree a l'ouverture, detruit a la fermeture, avec ses abonnements. Rien ne
 *   survit en memoire ni ne recharge en arriere-plan une fois la page quittee.
 * - Le store EST la facade : la page n'injecte que lui, jamais HttpClient.
 * - Lectures en `rxMethod` + `switchMap` : une nouvelle demande (changement de
 *   societe) annule la precedente, une reponse obsolete n'ecrase rien.
 * - Ecritures en `async` renvoyant un booleen : la page sait si elle peut
 *   fermer son dialogue, sans observer l'etat du store.
 * - Aucun etat derive stocke : `filtered` est un `computed`.
 */
export const ZonesStore = signalStore(
  withEntities<Zone>(),
  withState({ ...initialMutationState, loading: false, search: '' }),
  withComputed(({ entities, search }) => ({
    filtered: computed(() => {
      const term = search().trim().toLocaleLowerCase('fr');
      const zones = [...entities()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      return term ? zones.filter((zone) => zone.name.toLocaleLowerCase('fr').includes(term)) : zones;
    }),
  })),
  withMethods((store, api = inject(ZoneApiService), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);

    return {
      setSearch(search: string): void {
        patchState(store, { search });
      },

      load: rxMethod<unknown>(
        pipe(
          tap(() => patchState(store, { loading: true, failure: null })),
          switchMap(() =>
            api.list().pipe(
              tapResponse({
                next: (zones) => patchState(store, setAllEntities([...zones]), { loading: false }),
                error: (error: unknown) => patchState(store, { loading: false, failure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      ),

      /** Mutations : `true` si le serveur a accepte — la page ferme son dialogue a ce moment-la seulement. */
      async create(command: CreateZoneCommand): Promise<boolean> {
        return mutate(api.create(command), (zone) => patchState(store, addEntity(zone)), 'Zone créée.');
      },

      async rename(command: RenameZoneCommand): Promise<boolean> {
        return mutate(
          api.rename(command),
          (zone) => patchState(store, updateEntity({ id: zone.id, changes: zone })),
          'Zone renommée.',
        );
      },

      async remove(id: string): Promise<boolean> {
        return mutate(api.remove(id), () => patchState(store, removeEntity(id)), 'Zone supprimée.');
      },
    };
  }),
  withHooks({
    onInit(store) {
      // Premier chargement ET rechargement a chaque changement de societe
      // pilotee ; l'abonnement meurt avec le store, donc avec la page.
      store.load(inject(Store).select(selectActiveCompanyId));
    },
  }),
);
