import { DestroyRef, Injectable, computed, effect, inject, signal, untracked, type Signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { Actions, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { Subject, type Observable } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { ApiFailure } from '@core/models/api-failure.model';
import { authActions } from '@core/state/auth/auth.actions';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { toMachine } from '@domain/machines/machine.mapper';
import type { MachineDto } from '@domain/machines/machine.dto';
import type { Machine, StateCategory } from '@domain/machines/machine.model';
import type { EventDto } from '@domain/events/event.dto';
import { toSensorEvent } from '@domain/events/event.mapper';
import type { SensorEvent } from '@domain/events/event.model';
import { RealtimeService } from './realtime.service';

/** Points conserves par (machine, capteur) : ~2 min a une mesure toutes les 2 s. */
const SERIES_CAPACITY = 60;
/** Releves recents conserves pour les listes "derniers evenements". */
const RECENT_CAPACITY = 50;
/** Au plus une mise a jour de l'etat par seconde, quel que soit le debit du socket. */
const FLUSH_INTERVAL_MS = 1000;

export interface LatestReading {
  readonly value: number;
  /** ms epoch, instant de mesure. */
  readonly at: number;
}

interface MachineStatePayload {
  readonly machineId: string;
  readonly category: StateCategory;
  readonly startedAt: string;
  readonly reasonCode: string | null;
}

/** `GET /machines` embarque encore tous les evenements : on n'en garde que la fin. */
type MachineSnapshotDto = MachineDto & { readonly events?: readonly EventDto[] };

/**
 * Etat temps reel du parc — le SEUL consommateur des flux machine du socket.
 *
 * Pourquoi un store racine : tableau de bord, detail machine et en-tete lisent
 * la meme donnee vivante ; la tenir par page la ferait diverger et multiplierait
 * les abonnements socket.
 *
 * Pourquoi coalescer : le serveur emet `event:new` ET `machine:update` environ
 * toutes les 2 s PAR MACHINE. Appliquer chaque message re-rendrait l'ecran des
 * dizaines de fois par seconde. Ici, les messages s'accumulent (dernier etat
 * par machine) et l'etat n'est publie qu'une fois par seconde — et pas du tout
 * tant que l'onglet est cache.
 *
 *   socket -> pending (Map, dernier par machine) -> flush 1 Hz -> signals -> vues
 *
 * Chargement paresseux : rien n'est demande tant qu'aucune page n'appelle
 * `ensureLoaded()`.
 */
@Injectable({ providedIn: 'root' })
export class LiveMachinesStore {
  private readonly http = inject(HttpClient);
  private readonly realtime = inject(RealtimeService);

  private readonly byIdSignal = signal<Readonly<Record<string, Machine>>>({});
  private readonly latestSignal = signal<Readonly<Record<string, Readonly<Record<string, LatestReading>>>>>({});
  private readonly recentSignal = signal<readonly SensorEvent[]>([]);
  private readonly seriesVersion = signal(0);
  private readonly loadingSignal = signal(false);
  private readonly loadedSignal = signal(false);
  private readonly failureSignal = signal<ApiFailure | null>(null);

  /** Hors signals : tampons circulaires mutes en place, publies via `seriesVersion`. */
  private readonly series = new Map<string, number[]>();

  private pendingMachines = new Map<string, Machine>();
  private pendingEvents: SensorEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly ticketCreated = new Subject<{ readonly id: string; readonly machineId: string | null }>();
  private readonly stateChanged = new Subject<string>();
  private readonly seenTickets = new Set<string>();

  readonly byId = this.byIdSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly loaded = this.loadedSignal.asReadonly();
  readonly failure = this.failureSignal.asReadonly();
  /** Derniers releves, du plus recent au plus ancien. */
  readonly recentEvents = this.recentSignal.asReadonly();

  readonly machines: Signal<readonly Machine[]> = computed(() =>
    Object.values(this.byIdSignal()).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
  );

  /** Nombre de machines par etat mesure (repli sur `status` si l'etat est inconnu). */
  readonly stateCounts = computed(() => {
    const counts: Record<string, number> = {};
    for (const machine of this.machines()) {
      const key = machine.sleep ? 'SLEEP' : (machine.state?.category ?? machine.status);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  });

  /** Un ordre de reparation vient d'etre cree (dedoublonne : le serveur l'emet deux fois). */
  readonly ticketCreated$: Observable<{ readonly id: string; readonly machineId: string | null }> =
    this.ticketCreated.asObservable();
  /** L'etat mesure d'une machine a change (id de la machine) — ex. rafraichir un panneau d'arrets. */
  readonly stateChanged$: Observable<string> = this.stateChanged.asObservable();

  private readonly machineSignals = new Map<string, Signal<Machine | null>>();
  private readonly latestSignals = new Map<string, Signal<LatestReading | null>>();
  private readonly seriesSignals = new Map<string, Signal<readonly number[]>>();

  constructor() {
    const destroyRef = inject(DestroyRef);

    this.realtime
      .on<MachineDto>('machine:update')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((dto) => this.queueMachine(toMachine(dto)));

    this.realtime
      .on<EventDto>('event:new')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((dto) => this.queueEvent(toSensorEvent(dto)));

    this.realtime
      .on<MachineStatePayload>('machine:state')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((payload) => this.applyState(payload));

    for (const name of ['wake:pending', 'wake:done'] as const) {
      this.realtime
        .on<{ machineId: string }>(name)
        .pipe(takeUntilDestroyed(destroyRef))
        .subscribe(({ machineId }) => this.refreshMachine(machineId));
    }

    this.realtime
      .on<{ id: string; machineId?: string | null; machine?: { id: string } | null }>('repair-order:new')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((order) => this.announceTicket(order));

    // Fin de session : rien de l'utilisateur precedent ne doit survivre.
    inject(Actions)
      .pipe(ofType(authActions.sessionEnded), takeUntilDestroyed(destroyRef))
      .subscribe(() => this.reset());

    // Changement de societe pilotee : l'instantane n'est plus le bon.
    const activeCompanyId = inject(Store).selectSignal(selectActiveCompanyId);
    let previousCompany: string | null | undefined;
    effect(() => {
      const company = activeCompanyId();
      if (previousCompany !== undefined && company !== previousCompany && untracked(this.loadedSignal)) {
        this.reset();
        this.ensureLoaded();
      }
      previousCompany = company;
    });

    const onVisible = () => {
      if (!document.hidden) this.scheduleFlush();
    };
    document.addEventListener('visibilitychange', onVisible);
    destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisible);
      if (this.flushTimer) clearTimeout(this.flushTimer);
    });
  }

  /** Charge l'instantane une fois ; les appels suivants ne font rien. */
  ensureLoaded(): void {
    if (this.loadedSignal() || this.loadingSignal()) return;
    this.reload();
  }

  reload(): void {
    this.loadingSignal.set(true);
    this.failureSignal.set(null);
    this.http.get<readonly MachineSnapshotDto[]>('/machines', tenantScoped()).subscribe({
      next: (dtos) => {
        const byId: Record<string, Machine> = {};
        const latest: Record<string, Record<string, LatestReading>> = {};
        this.series.clear();
        for (const dto of dtos) {
          byId[dto.id] = toMachine(dto);
          this.seedFromSnapshot(dto, latest);
        }
        this.byIdSignal.set(byId);
        this.latestSignal.set(latest);
        this.seriesVersion.update((v) => v + 1);
        this.loadingSignal.set(false);
        this.loadedSignal.set(true);
      },
      error: (error: unknown) => {
        this.loadingSignal.set(false);
        this.failureSignal.set(toApiFailure(error));
      },
    });
  }

  /** Signal d'une machine, memoise par id. */
  machine(id: string): Signal<Machine | null> {
    let result = this.machineSignals.get(id);
    if (!result) {
      result = computed(() => this.byIdSignal()[id] ?? null);
      this.machineSignals.set(id, result);
    }
    return result;
  }

  /** Dernier releve d'un capteur d'une machine. */
  latest(machineId: string, sensorType: string): Signal<LatestReading | null> {
    const key = `${machineId}|${sensorType}`;
    let result = this.latestSignals.get(key);
    if (!result) {
      result = computed(() => this.latestSignal()[machineId]?.[sensorType] ?? null);
      this.latestSignals.set(key, result);
    }
    return result;
  }

  /** Dernieres valeurs d'un capteur (ordre chronologique), pour une mini-courbe. */
  seriesOf(machineId: string, sensorType: string): Signal<readonly number[]> {
    const key = `${machineId}|${sensorType}`;
    let result = this.seriesSignals.get(key);
    if (!result) {
      result = computed(() => {
        this.seriesVersion();
        return [...(this.series.get(key) ?? [])];
      });
      this.seriesSignals.set(key, result);
    }
    return result;
  }

  /** Remplace une machine apres une action locale (reset, veille…) sans attendre le socket. */
  upsert(machine: Machine): void {
    this.byIdSignal.update((all) => ({ ...all, [machine.id]: machine }));
  }

  remove(id: string): void {
    this.byIdSignal.update(({ [id]: _removed, ...rest }) => rest);
  }

  /** Relit une seule machine (ex. apres un reveil) — jamais tout le parc. */
  refreshMachine(id: string): void {
    this.http.get<MachineDto>(`/machines/${id}`).subscribe({
      next: (dto) => this.upsert(toMachine(dto)),
      error: () => undefined,
    });
  }

  private reset(): void {
    this.pendingMachines.clear();
    this.pendingEvents = [];
    this.series.clear();
    this.seenTickets.clear();
    this.byIdSignal.set({});
    this.latestSignal.set({});
    this.recentSignal.set([]);
    this.loadedSignal.set(false);
    this.failureSignal.set(null);
    this.seriesVersion.update((v) => v + 1);
  }

  private seedFromSnapshot(dto: MachineSnapshotDto, latest: Record<string, Record<string, LatestReading>>): void {
    const events = (dto.events ?? []).map(toSensorEvent).sort((a, b) => a.at - b.at);
    for (const event of events.slice(-SERIES_CAPACITY * 4)) {
      if (event.value === null) continue;
      this.appendSample(event);
      (latest[event.machineId] ??= {})[event.sensorType] = { value: event.value, at: event.at };
    }
  }

  private queueMachine(machine: Machine): void {
    this.pendingMachines.set(machine.id, machine);
    this.scheduleFlush();
  }

  private queueEvent(event: SensorEvent): void {
    this.pendingEvents.push(event);
    this.scheduleFlush();
  }

  /** Changement d'etat : rare, applique a la prochaine publication. */
  private applyState(payload: MachineStatePayload): void {
    const current = this.pendingMachines.get(payload.machineId) ?? this.byIdSignal()[payload.machineId];
    if (!current) return;
    this.queueMachine({
      ...current,
      state: { category: payload.category, since: payload.startedAt, reasonCode: payload.reasonCode },
    });
    this.stateChanged.next(payload.machineId);
  }

  private announceTicket(order: { id: string; machineId?: string | null; machine?: { id: string } | null }): void {
    if (!order?.id || this.seenTickets.has(order.id)) return;
    this.seenTickets.add(order.id);
    if (this.seenTickets.size > 200) this.seenTickets.delete(this.seenTickets.values().next().value as string);
    this.ticketCreated.next({ id: order.id, machineId: order.machineId ?? order.machine?.id ?? null });
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null || document.hidden) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (document.hidden) return; // repris au retour de l'onglet (visibilitychange)
      this.flush();
    }, FLUSH_INTERVAL_MS);
  }

  private flush(): void {
    const machines = this.pendingMachines;
    const events = this.pendingEvents;
    this.pendingMachines = new Map();
    this.pendingEvents = [];

    if (machines.size > 0) {
      this.byIdSignal.update((all) => {
        const next = { ...all };
        for (const [id, machine] of machines) {
          // Un evenement d'une machine hors de l'instantane (autre societe,
          // pas encore chargee) n'est pas ajoute : l'instantane fait foi.
          if (this.loadedSignal() && !next[id]) continue;
          next[id] = machine;
        }
        return next;
      });
    }

    if (events.length > 0) {
      const withValue = events.filter((event) => event.value !== null);
      if (withValue.length > 0) {
        for (const event of withValue) this.appendSample(event);
        this.latestSignal.update((all) => {
          const next = { ...all };
          for (const event of withValue) {
            next[event.machineId] = { ...next[event.machineId], [event.sensorType]: { value: event.value!, at: event.at } };
          }
          return next;
        });
        this.seriesVersion.update((v) => v + 1);
      }
      const newestFirst = [...events].reverse();
      this.recentSignal.update((recent) => [...newestFirst, ...recent].slice(0, RECENT_CAPACITY));
    }
  }

  private appendSample(event: SensorEvent): void {
    const key = `${event.machineId}|${event.sensorType}`;
    let buffer = this.series.get(key);
    if (!buffer) {
      buffer = [];
      this.series.set(key, buffer);
    }
    buffer.push(event.value!);
    if (buffer.length > SERIES_CAPACITY) buffer.splice(0, buffer.length - SERIES_CAPACITY);
  }
}
