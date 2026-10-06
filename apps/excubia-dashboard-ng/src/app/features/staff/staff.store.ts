import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, setEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { catchError, forkJoin, map, of, pipe, switchMap, tap } from 'rxjs';
import { StaffApiService } from '@domain/staff/staff-api.service';
import { ZoneApiService } from '@domain/zones/zone-api.service';
import { SkillApiService } from '@domain/skills/skill-api.service';
import type {
  AssignableRole,
  CreateStaffMemberCommand,
  StaffMember,
  UpdateStaffMemberCommand,
} from '@domain/staff/staff-member.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { buildRoleOptions, roleLabelOf } from './staff-roles';

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('fr');

/** Recherche plein texte : nom, email, role, zones, competences. */
export const filterStaff = (members: readonly StaffMember[], search: string): StaffMember[] => {
  const term = normalize(search.trim());
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (!term) return sorted;
  return sorted.filter((member) =>
    [member.name, member.email, roleLabelOf(member), ...member.zoneLabels, ...member.skills].some((value) =>
      normalize(value).includes(term),
    ),
  );
};

/**
 * Zones proposees : le referentiel (une societe neuve doit pouvoir affecter
 * son premier membre), complete par les libelles deja portes par le
 * personnel, qui peuvent le preceder.
 */
export const mergeZoneLabels = (zoneNames: readonly string[], members: readonly StaffMember[]): string[] =>
  [...new Set([...zoneNames, ...members.flatMap((member) => member.zoneLabels)])].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  );

/**
 * Etat de la page Personnel — meme motif que `ZonesStore`.
 *
 * Personnel, zones et roles sont charges ENSEMBLE et recharges a chaque
 * changement de societe pilotee ; zones et roles ne servent qu'a la saisie,
 * leur echec ne doit donc pas vider la liste. Le catalogue de competences,
 * non scope, n'est lu qu'une fois.
 */
export const StaffStore = signalStore(
  withEntities<StaffMember>(),
  withState({
    ...initialMutationState,
    loading: false,
    search: '',
    zoneNames: [] as readonly string[],
    roles: [] as readonly AssignableRole[],
    /** `GET /roles` a echoue : sans id de role, aucune attribution n'est possible. */
    rolesUnavailable: false,
    skillCatalog: [] as readonly string[],
  }),
  withComputed(({ entities, search, zoneNames, roles }, auth = inject(AuthFacade)) => ({
    filtered: computed(() => filterStaff(entities(), search())),
    zoneOptions: computed(() => mergeZoneLabels(zoneNames(), entities())),
    roleOptions: computed(() => buildRoleOptions(roles(), new Set(auth.user()?.permissions ?? []))),
  })),
  withMethods(
    (
      store,
      api = inject(StaffApiService),
      zones = inject(ZoneApiService),
      skills = inject(SkillApiService),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);

      /** Attribution puis relecture : `/roles/assign` ne renvoie pas la fiche. */
      const assign = (userId: string, roleId: string, success?: string) =>
        mutate(
          api.assignRole(userId, roleId).pipe(switchMap(() => api.get(userId))),
          (member) => patchState(store, setEntity(member)),
          success,
        );

      return {
        setSearch(search: string): void {
          patchState(store, { search });
        },

        clearFailure(): void {
          patchState(store, { failure: null });
        },

        load: rxMethod<unknown>(
          pipe(
            tap(() => patchState(store, { loading: true, failure: null })),
            switchMap(() =>
              forkJoin({
                members: api.list(),
                zoneNames: zones.list().pipe(
                  map((list) => list.map((zone) => zone.name)),
                  catchError(() => of([] as string[])),
                ),
                roles: api.listRoles().pipe(catchError(() => of(null))),
              }).pipe(
                tapResponse({
                  next: ({ members, zoneNames, roles }) =>
                    patchState(store, setAllEntities([...members]), {
                      loading: false,
                      zoneNames,
                      roles: roles ?? [],
                      rolesUnavailable: roles === null,
                    }),
                  error: (error: unknown) => patchState(store, { loading: false, failure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        loadSkillCatalog: rxMethod<void>(
          pipe(
            switchMap(() =>
              skills.list().pipe(
                tapResponse({
                  next: (skillCatalog) => patchState(store, { skillCatalog }),
                  // Simple suggestion : la saisie libre reste possible.
                  error: () => patchState(store, { skillCatalog: [] }),
                }),
              ),
            ),
          ),
        ),

        /**
         * Creation, puis attribution d'un role personnalise le cas echeant.
         * Vrai des que le compte existe : un echec d'attribution est notifie,
         * mais rejouer la creation se heurterait a l'email deja pris.
         */
        async create(command: CreateStaffMemberCommand, assignRoleId: string | null): Promise<boolean> {
          const createdRef: { id?: string } = {};
          const created = await mutate(
            api.create(command),
            (member) => {
              createdRef.id = member.id;
              patchState(store, addEntity(member));
            },
            assignRoleId ? undefined : 'Membre du personnel créé.',
          );
          if (created && createdRef.id && assignRoleId) {
            await assign(createdRef.id, assignRoleId, 'Membre du personnel créé et rôle attribué.');
          }
          return created;
        },

        /** Fiche puis, si demande, role — deux droits distincts, deux routes. */
        async update(command: UpdateStaffMemberCommand, assignRoleId: string | null): Promise<boolean> {
          const updated = await mutate(
            api.update(command),
            (member) => patchState(store, setEntity(member)),
            assignRoleId ? undefined : 'Fiche mise à jour.',
          );
          if (!updated || !assignRoleId) return updated;
          return assign(command.id, assignRoleId, 'Fiche mise à jour et rôle attribué.');
        },

        /** Role seul, pour qui detient `role:assign` sans `user:update`. */
        async assignRole(userId: string, roleId: string): Promise<boolean> {
          return assign(userId, roleId, 'Rôle attribué.');
        },

        async remove(id: string): Promise<boolean> {
          return mutate(api.remove(id), () => patchState(store, removeEntity(id)), 'Membre supprimé.');
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      store.load(inject(Store).select(selectActiveCompanyId));
      store.loadSkillCatalog();
    },
  }),
);
