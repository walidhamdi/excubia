import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { NotificationService } from '@core/errors/notification.service';
import { RepairOrderInbox } from '@core/realtime/repair-order-inbox.service';
import { StatusTag } from '@shared/ui/status-tag';
import { StatCard } from '@shared/ui/stat-card';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import { exportPdf } from '@shared/export/pdf-export';
import { orderDurations } from '@domain/repair-orders/repair-order.mapper';
import { sensorLabel } from '@domain/events/event.model';
import { ROLE_LABELS, type Role } from '@core/models/role.model';
import { RepairOrderDetailStore } from '../../repair-order-detail.store';
import { RepairOrdersStore } from '../../repair-orders.store';
import { availableActions, orderPdfSections, orderSummaryText } from '../../repair-order-view';
import { OrderTimeline } from '../../components/order-timeline/order-timeline';
import { EscalationPanel } from '../../components/escalation-panel/escalation-panel';
import { OrderReport } from '../../components/order-report/order-report';
import { OrderReferences } from '../../components/order-references/order-references';
import { SensorSnapshotCharts } from '../../components/sensor-snapshot-charts/sensor-snapshot-charts';
import { ResolveOrderDialog, type ResolveFormResult } from '../../components/resolve-order-dialog/resolve-order-dialog';

/** Seules destinations de retour acceptees depuis `history.state` (pas d'URL arbitraire). */
const RETURN_TARGETS = ['/my-activity'];

/**
 * Detail d'un ordre — route enfant `/repair-orders/:id`, en dialogue au-dessus
 * de la liste. Fermer revient a la liste AVEC ses filtres (query params
 * preserves), ou a « Mon activite » si l'on en vient.
 *
 * Ne charge que CET ordre et ses annexes. Apres une action, la liste parente
 * (si presente) recharge cette seule ligne.
 */
@Component({
  selector: 'app-repair-order-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    StatusTag,
    StatCard,
    EmptyState,
    ErrorState,
    LoadingState,
    DurationPipe,
    OrderTimeline,
    EscalationPanel,
    OrderReport,
    OrderReferences,
    SensorSnapshotCharts,
    ResolveOrderDialog,
  ],
  providers: [RepairOrderDetailStore],
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    .toolbar .spacer {
      flex: 1;
    }
    .head {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .machine {
      font-size: 1.125rem;
      font-weight: 700;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
    .tags {
      display: flex;
      gap: 0.375rem;
      align-items: flex-start;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
      gap: 0.5rem;
      margin-bottom: 1rem;
    }
    section {
      margin-bottom: 1.25rem;
    }
    h2 {
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.5rem;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
      gap: 0.25rem 1rem;
      font-size: 0.875rem;
      margin: 0;
    }
    .facts dt {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .facts dd {
      margin: 0 0 0.375rem;
    }
    .assign {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
      padding: 0.75rem;
      margin-bottom: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .assign p-select {
      flex: 1 1 14rem;
    }
    .warning {
      color: var(--p-red-500);
      font-size: 0.8125rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="true"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [maximizable]="true"
      [header]="header()"
      [style]="{ width: '64rem' }"
      [breakpoints]="{ '960px': '95vw', '640px': '100vw' }"
      [dismissableMask]="true"
    >
      @if (store.loading()) {
        <app-loading-state [rows]="6" />
      } @else if (store.loadFailure(); as failure) {
        <app-error-state [message]="failure.message" (retry)="store.reload()" />
      } @else if (store.notFound()) {
        <app-empty-state icon="pi pi-search" message="Cet ordre est introuvable, ou n'appartient pas à votre société." />
      } @else if (store.order(); as order) {
        <div class="toolbar">
          @if (actions().accept) {
            <p-button label="Prendre en charge" icon="pi pi-user-plus" size="small" [loading]="store.saving()" (onClick)="accept()" />
          }
          @if (actions().start) {
            <p-button label="Démarrer" icon="pi pi-play" size="small" [loading]="store.saving()" (onClick)="start()" />
          }
          @if (actions().resolve) {
            <p-button label="Clôturer l'intervention" icon="pi pi-check" size="small" severity="success" (onClick)="resolveOpen.set(true)" />
          }
          @if (actions().assign) {
            <p-button label="Affecter" icon="pi pi-users" size="small" severity="secondary" [outlined]="true" (onClick)="openAssign()" />
          }
          @if (actions().close) {
            <p-button label="Fermer l'ordre" icon="pi pi-lock" size="small" severity="secondary" [outlined]="true" (onClick)="confirmClose()" />
          }
          <span class="spacer"></span>
          <p-button icon="pi pi-file-pdf" size="small" severity="secondary" [text]="true" ariaLabel="Exporter en PDF" [loading]="exporting()" (onClick)="exportPdf()" />
          <p-button icon="pi pi-copy" size="small" severity="secondary" [text]="true" ariaLabel="Copier le résumé" (onClick)="copySummary()" />
        </div>

        @if (assignOpen()) {
          <div class="assign">
            <label for="assign-user" class="muted">Affecter à</label>
            <p-select
              inputId="assign-user"
              [options]="userOptions()"
              optionLabel="label"
              optionValue="value"
              [filter]="true"
              filterBy="label"
              placeholder="Choisir une personne"
              [loading]="store.usersLoading()"
              [(ngModel)]="assigneeId"
              appendTo="body"
            />
            <p-button label="Affecter" size="small" [disabled]="!assigneeId() || store.saving()" [loading]="store.saving()" (onClick)="assign()" />
            <p-button label="Annuler" size="small" severity="secondary" [text]="true" (onClick)="assignOpen.set(false)" />
          </div>
        }

        <div class="head">
          <div>
            <div class="machine">{{ order.machineName }}</div>
            <div class="muted">{{ machineLine() }}</div>
          </div>
          <div class="tags">
            <app-status-tag kind="priority" [value]="order.priority" />
            <app-status-tag kind="ticket" [value]="order.status" />
          </div>
        </div>

        <div class="stats">
          <app-stat-card label="Code erreur" [value]="order.errorCode ? '#' + order.errorCode : '—'" [tone]="order.errorCode ? 'danger' : 'neutral'" />
          <app-stat-card label="Attente" [value]="durations().waitSeconds | duration" hint="Création → prise en charge" />
          <app-stat-card label="Réparation" [value]="durations().repairSeconds | duration" hint="Prise en charge → résolution" />
          <app-stat-card label="Durée totale" [value]="durations().totalSeconds === null ? 'En cours' : (durations().totalSeconds | duration)" />
        </div>

        <section>
          <h2>Ordre</h2>
          <dl class="facts">
            <div><dt>Description</dt><dd>{{ order.description ?? 'Aucune description' }}</dd></div>
            <div>
              <dt>Technicien</dt>
              <dd>{{ order.assignee?.name ?? 'Non assigné' }} @if (assigneeRole()) {<span class="muted">· {{ assigneeRole() }}</span>}</dd>
            </div>
            <div><dt>Créé le</dt><dd>{{ order.createdAt | date: 'medium' }}</dd></div>
            @if (order.acceptedAt) {
              <div><dt>Pris en charge le</dt><dd>{{ order.acceptedAt | date: 'medium' }}</dd></div>
            }
            @if (order.resolvedAt) {
              <div><dt>Résolu le</dt><dd>{{ order.resolvedAt | date: 'medium' }}</dd></div>
            }
            @if (order.reopenedAt) {
              <div><dt>Rouvert le</dt><dd>{{ order.reopenedAt | date: 'medium' }} — {{ order.reopenReason ?? 'capteurs' }}</dd></div>
            }
          </dl>
          @if (order.inconsistencyDetected) {
            <p class="warning" role="alert">Incohérence : les capteurs contredisent la résolution déclarée.</p>
          }
        </section>

        @if (order.detection; as detection) {
          <section>
            <h2>Contexte de détection</h2>
            <dl class="facts">
              <div><dt>Mesure</dt><dd>{{ detectionMetric() }}</dd></div>
              @if (detection.alertAtOrAbove !== null) {
                <div>
                  <dt>Seuils</dt>
                  <dd>normal &lt; {{ detection.normalBelow }} {{ detection.unit }} · alerte ≥ {{ detection.alertAtOrAbove }} {{ detection.unit }}</dd>
                </div>
              }
              @if (detection.windowStart) {
                <div><dt>Fenêtre</dt><dd>{{ detection.windowStart | date: 'HH:mm:ss' }} → {{ detection.windowEnd | date: 'HH:mm:ss' }}</dd></div>
              }
            </dl>
          </section>
        }

        @if (order.sensorSnapshot; as snapshot) {
          <section>
            <h2>Relevés à l'ouverture</h2>
            <dl class="facts">
              @if (snapshot.peakCurrent !== null) {
                <div><dt>Courant pic</dt><dd>{{ snapshot.peakCurrent | number: '1.1-1' }} A <span class="muted">(réf. {{ snapshot.referenceCurrent ?? '—' }} A)</span></dd></div>
              }
              @if (snapshot.peakVibration !== null) {
                <div><dt>Vibration pic</dt><dd>{{ snapshot.peakVibration | number: '1.2-2' }} <span class="muted">(réf. {{ snapshot.referenceVibration ?? '—' }})</span></dd></div>
              }
              <div><dt>Déclencheur</dt><dd>{{ snapshot.triggerType ?? '—' }} · {{ snapshot.triggerAt | date: 'HH:mm:ss' }}</dd></div>
            </dl>
            @if (snapshot.series.length) {
              @defer (on idle) {
                <app-sensor-snapshot-charts [snapshot]="snapshot" />
              } @placeholder {
                <app-loading-state [rows]="2" />
              }
            }
          </section>
        }

        @if (store.escalation(); as escalation) {
          <section>
            <h2>Escalade</h2>
            <app-escalation-panel [status]="escalation" />
          </section>
        }

        <section>
          <h2>Chronologie</h2>
          <app-order-timeline [entries]="store.timeline()" />
        </section>

        <section>
          <h2>Rapport d'intervention</h2>
          <app-order-report [order]="order" />
        </section>

        @defer (on idle) {
          <app-order-references [knowledge]="store.knowledge()" [fixes]="store.fixes()" [errorCode]="order.errorCode" />
        }

        <app-resolve-order-dialog
          [visible]="resolveOpen()"
          [saving]="store.saving()"
          [canUpload]="canUpload()"
          [failureMessage]="store.failure()?.message ?? null"
          (submitted)="resolve($event)"
          (close)="resolveOpen.set(false)"
        />
      }
    </p-dialog>
  `,
})
export class RepairOrderDetail {
  protected readonly store = inject(RepairOrderDetailStore);
  /** Present quand le detail s'ouvre au-dessus de la liste ; absent sinon. */
  private readonly list = inject(RepairOrdersStore, { optional: true });
  private readonly inbox = inject(RepairOrderInbox);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  private readonly notifications = inject(NotificationService);
  private readonly permissions = inject(PermissionService);

  /** Parametre de route `:id`. */
  readonly id = input.required<string>();

  private readonly canUpdate = this.permissions.can('ticket:update');
  private readonly canAssign = this.permissions.can('ticket:assign');
  private readonly canClose = this.permissions.can('ticket:close');
  private readonly canReadUsers = this.permissions.can('user:read');
  protected readonly canUpload = this.permissions.can('upload:create');

  protected readonly resolveOpen = signal(false);
  protected readonly assignOpen = signal(false);
  protected readonly assigneeId = signal<string | null>(null);
  protected readonly exporting = signal(false);

  private readonly returnTo: string | null = (() => {
    const target = (history.state as { returnTo?: unknown } | null)?.returnTo;
    return typeof target === 'string' && RETURN_TARGETS.includes(target) ? target : null;
  })();

  protected readonly header = computed(() => {
    const order = this.store.order();
    return order ? `Ordre — ${order.machineName}` : 'Ordre de réparation';
  });

  protected readonly actions = computed(() => {
    const order = this.store.order();
    const none = { accept: false, start: false, resolve: false, close: false, assign: false };
    return order
      ? availableActions(order, {
          update: this.canUpdate(),
          assign: this.canAssign(),
          close: this.canClose(),
          readUsers: this.canReadUsers(),
        })
      : none;
  });

  protected readonly durations = computed(() => {
    const order = this.store.order();
    return order ? orderDurations(order) : { waitSeconds: null, repairSeconds: null, totalSeconds: null };
  });

  protected readonly machineLine = computed(() => {
    const order = this.store.order();
    const machine = order?.machine;
    return [machine?.brand, machine?.type, order?.zone, machine?.line ? `ligne ${machine.line}` : null]
      .filter(Boolean)
      .join(' · ');
  });

  protected readonly assigneeRole = computed(() => {
    const role = this.store.order()?.assignee?.role;
    return role ? (ROLE_LABELS[role as Role] ?? role) : null;
  });

  protected readonly detectionMetric = computed(() => {
    const metric = this.store.order()?.detection?.metric;
    return metric ? sensorLabel(metric.toUpperCase()) : '—';
  });

  protected readonly userOptions = computed(() =>
    this.store.users().map((user) => ({ value: user.id, label: `${user.name} — ${ROLE_LABELS[user.role] ?? user.role}` })),
  );

  constructor() {
    this.store.load(this.id);
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.closeDetail();
  }

  private closeDetail(): void {
    if (this.returnTo) {
      void this.router.navigateByUrl(this.returnTo);
      return;
    }
    void this.router.navigate(['..'], { relativeTo: this.route, queryParamsHandling: 'preserve' });
  }

  private afterChange(done: boolean): boolean {
    if (done) {
      this.list?.refreshOne(this.id());
      this.inbox.refresh();
    }
    return done;
  }

  protected async accept(): Promise<void> {
    this.afterChange(await this.store.accept());
  }

  protected async start(): Promise<void> {
    this.afterChange(await this.store.start());
  }

  protected openAssign(): void {
    this.assigneeId.set(this.store.order()?.assignee?.id ?? null);
    this.assignOpen.set(true);
    if (!this.store.users().length) this.store.loadUsers();
  }

  protected async assign(): Promise<void> {
    const userId = this.assigneeId();
    if (!userId) return;
    if (this.afterChange(await this.store.assign(userId))) this.assignOpen.set(false);
  }

  protected async resolve(result: ResolveFormResult): Promise<void> {
    if (this.afterChange(await this.store.resolve(result))) this.resolveOpen.set(false);
  }

  protected async confirmClose(): Promise<void> {
    const order = this.store.order();
    if (!order) return;
    const confirmed = await this.passwordConfirm.ask({
      title: "Fermer l'ordre",
      message: `L'ordre de ${order.machineName} sera clôturé définitivement.`,
      confirmLabel: 'Fermer',
    });
    if (confirmed) this.afterChange(await this.store.close());
  }

  protected async exportPdf(): Promise<void> {
    const order = this.store.order();
    if (!order || this.exporting()) return;
    this.exporting.set(true);
    try {
      const name = `ordre-${order.errorCode ?? order.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}`;
      await exportPdf(
        name,
        `Ordre de réparation — ${order.machineName}`,
        orderPdfSections(order, this.store.timeline(), this.store.knowledge(), this.store.fixes()),
      );
    } catch {
      this.notifications.error("L'export PDF a échoué.");
    } finally {
      this.exporting.set(false);
    }
  }

  protected async copySummary(): Promise<void> {
    const order = this.store.order();
    if (!order) return;
    try {
      await navigator.clipboard.writeText(orderSummaryText(order));
      this.notifications.success('Résumé copié dans le presse-papiers.');
    } catch {
      this.notifications.error('Copie impossible : le navigateur a refusé l’accès au presse-papiers.');
    }
  }
}
