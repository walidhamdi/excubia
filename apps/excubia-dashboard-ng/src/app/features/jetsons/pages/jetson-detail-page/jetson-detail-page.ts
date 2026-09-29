import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TabsModule } from 'primeng/tabs';
import { TagModule } from 'primeng/tag';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { PageHeader } from '@shared/ui/page-header';
import { ErrorState, LoadingState } from '@shared/ui/state-views';
import type { JetsonCommand } from '@domain/jetsons/jetsons.model';
import { JetsonDetailStore } from '../../jetson-detail.store';
import { presentJetsonStatus, removalMessage } from '../../jetson-labels';
import { JetsonIdentityPanel, type BindableMachine } from '../../components/jetson-identity-panel';
import { JetsonSensorsPanel } from '../../components/jetson-sensors-panel';
import { JetsonHistoryPanel } from '../../components/jetson-history-panel';
import { JetsonActionsPanel } from '../../components/jetson-actions-panel';

type DetailTab = 'identity' | 'sensors' | 'history' | 'actions';

/**
 * Detail d'un boitier — `/jetsons/:id`, conteneur.
 *
 * Une page plutot qu'un dialogue : l'URL se partage (« regarde ce boitier »)
 * et le retour navigateur ferme naturellement le detail.
 */
@Component({
  selector: 'app-jetson-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonModule,
    TabsModule,
    TagModule,
    PageHeader,
    ErrorState,
    LoadingState,
    JetsonIdentityPanel,
    JetsonSensorsPanel,
    JetsonHistoryPanel,
    JetsonActionsPanel,
  ],
  providers: [JetsonDetailStore],
  styles: `
    .back {
      margin-bottom: 0.5rem;
    }
    .tags {
      display: flex;
      gap: 0.375rem;
      flex-wrap: wrap;
    }
    p-tabpanels {
      padding: 0.25rem 0 0;
    }
  `,
  template: `
    <div class="back">
      <p-button label="Flotte" icon="pi pi-arrow-left" [text]="true" size="small" severity="secondary" routerLink="/jetsons" />
    </div>

    @if (store.loadFailure(); as failure) {
      <app-error-state [message]="failure.message" (retry)="store.load(id())" />
    } @else if (store.jetson(); as jetson) {
      <app-page-header [title]="jetson.label ?? 'Boîtier sans nom'" [subtitle]="jetson.companyName ?? (isSuperAdmin() ? 'Pool plateforme' : null)">
        <div class="tags">
          <p-tag [value]="status().label" [severity]="status().severity" />
          <p-tag [value]="jetson.online ? 'En ligne' : 'Hors ligne'" [severity]="jetson.online ? 'success' : 'secondary'" />
        </div>
      </app-page-header>

      <p-tabs [value]="tab()" (valueChange)="selectTab($any($event))" [scrollable]="true">
        <p-tablist>
          <p-tab value="identity">Identité</p-tab>
          <p-tab value="sensors">Capteurs</p-tab>
          <p-tab value="history">Historique</p-tab>
          <p-tab value="actions">Actions</p-tab>
        </p-tablist>
        <p-tabpanels>
          <p-tabpanel value="identity">
            <app-jetson-identity-panel
              [jetson]="jetson"
              [companies]="tenant.selectableCompanies()"
              [machines]="bindableMachines()"
              [machinesLoading]="live.loading()"
              [saving]="store.saving()"
              [isSuperAdmin]="isSuperAdmin()"
              [canRename]="canRename()"
              [canAllocate]="canAllocate()"
              [canBind]="canBind()"
              [canDelete]="canDelete()"
              (rename)="store.rename($event)"
              (allocate)="store.allocate($event)"
              (bind)="store.bind($event)"
              (unbind)="store.unbind()"
              (remove)="confirmRemove()"
            />
          </p-tabpanel>
          <p-tabpanel value="sensors">
            @if (store.sensorsFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.loadSensors(jetson.id)" />
            } @else if (store.sensors(); as report) {
              <app-jetson-sensors-panel [report]="report" [bound]="!!jetson.machine" />
            } @else {
              <app-loading-state [rows]="3" />
            }
          </p-tabpanel>
          <p-tabpanel value="history">
            @if (store.historyFailure(); as failure) {
              <app-error-state [message]="failure.message" (retry)="store.loadHistory(jetson.id)" />
            } @else if (store.history(); as history) {
              <app-jetson-history-panel [assignments]="history" />
            } @else {
              <app-loading-state [rows]="3" />
            }
          </p-tabpanel>
          <p-tabpanel value="actions">
            <app-jetson-actions-panel
              [canCommand]="canCommand()"
              [busy]="store.saving()"
              [result]="store.commandResult()"
              (send)="sendCommand($event)"
            />
          </p-tabpanel>
        </p-tabpanels>
      </p-tabs>
    } @else {
      <app-loading-state [rows]="6" />
    }
  `,
})
export class JetsonDetailPage {
  /** Parametre de route `:id`, lie par `withComponentInputBinding`. */
  readonly id = input.required<string>();

  protected readonly store = inject(JetsonDetailStore);
  protected readonly tenant = inject(TenantFacade);
  protected readonly live = inject(LiveMachinesStore);
  protected readonly isSuperAdmin = inject(AuthFacade).isSuperAdmin;
  private readonly passwordConfirm = inject(PasswordConfirmService);
  private readonly router = inject(Router);

  private readonly permissions = inject(PermissionService);
  protected readonly canRename = this.permissions.can('jetson:update');
  protected readonly canAllocate = this.permissions.can('jetson:allocate');
  protected readonly canBind = this.permissions.can('jetson:bind-machine');
  protected readonly canDelete = this.permissions.can('jetson:delete');
  protected readonly canCommand = this.permissions.can('jetson:command');

  protected readonly tab = signal<DetailTab>('identity');

  protected readonly status = computed(() => presentJetsonStatus(this.store.jetson()?.status ?? ''));

  /**
   * Machines de la societe du boitier, libres ou deja surveillees par lui.
   * Lues dans l'instantane temps reel partage (aucune requete de plus).
   */
  protected readonly bindableMachines = computed<BindableMachine[]>(() => {
    const jetson = this.store.jetson();
    if (!jetson?.companyId) return [];
    return this.live
      .machines()
      .filter((machine) => machine.companyId === jetson.companyId && (!machine.jetson || machine.jetson.id === jetson.id))
      .map((machine) => ({ id: machine.id, label: machine.zone ? `${machine.name} — ${machine.zone.name}` : machine.name }));
  });

  constructor() {
    // Signal : suit le parametre si l'on navigue d'un boitier a l'autre.
    this.store.load(this.id);
    // L'instantane du parc n'est demande que si l'utilisateur peut affecter.
    if (this.canBind()) this.live.ensureLoaded();
  }

  protected selectTab(tab: DetailTab): void {
    this.tab.set(tab);
    // Relu a chaque ouverture de l'onglet : la telemetrie avance.
    if (tab === 'sensors') this.store.loadSensors(this.id());
    if (tab === 'history') this.store.loadHistory(this.id());
  }

  protected async sendCommand(command: JetsonCommand): Promise<void> {
    await this.store.command(command);
  }

  protected async confirmRemove(): Promise<void> {
    const jetson = this.store.jetson();
    if (!jetson) return;
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer le boîtier',
      message: removalMessage(jetson),
      confirmLabel: 'Supprimer',
    });
    if (confirmed && (await this.store.remove())) await this.router.navigate(['/jetsons']);
  }
}
