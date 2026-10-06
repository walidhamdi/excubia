import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import { PermissionService } from '@core/permissions/permission.service';
import { TourButton } from '@core/tour/tour-button';
import { AiHealthCard } from '../../components/ai-health-card/ai-health-card';
import { JetsonHealthCard } from '../../components/jetson-health-card/jetson-health-card';
import { SystemHealthStore } from '../../system-health.store';
import { buildSystemHealthTourSteps } from '../../system-health-tour.steps';

const TIME = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Sante systeme : processus API, volumes en base, modele IA, boitiers et leurs
 * constantes.
 *
 * La version React protegeait l'ecran par un mot de passe code en dur dans le
 * bundle — c'est-a-dire lisible par tous. Ici, seule la permission serveur
 * `systemhealth:read` (guard de route + 403 serveur) fait foi. Elle est de
 * portee PLATEFORME : la page n'existe que pour le SUPER_ADMIN.
 */
@Component({
  selector: 'app-system-health-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonModule,
    TagModule,
    MessageModule,
    TourButton,
    PageHeader,
    StatCard,
    EmptyState,
    ErrorState,
    LoadingState,
    DurationPipe,
    JetsonHealthCard,
    AiHealthCard,
  ],
  providers: [SystemHealthStore],
  styles: `
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 1rem;
      margin-bottom: 1rem;
    }
    section {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      padding: 0.875rem 1rem;
      margin-bottom: 1rem;
    }
    h2 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0 0 0.75rem;
    }
    dl {
      margin: 0;
      display: grid;
      gap: 0.375rem;
      font-size: 0.8125rem;
    }
    dl > div {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
    }
    dt {
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .bar {
      height: 0.375rem;
      border-radius: 999px;
      background: var(--p-content-border-color);
      overflow: hidden;
      margin: 0.25rem 0 0.5rem;
    }
    .bar > span {
      display: block;
      height: 100%;
      background: var(--p-green-500);
    }
    .bar.lvl-warn > span {
      background: var(--p-orange-500);
    }
    .bar.lvl-danger > span {
      background: var(--p-red-500);
    }
    .counts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
      gap: 0.5rem;
    }
    .list {
      display: grid;
      gap: 0.5rem;
    }
    .unequipped {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding: 0.375rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
    .unequipped:last-child {
      border-bottom: 0;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Santé système" [subtitle]="subtitle()">
      <app-tour-button
        tourId="system-health"
        [steps]="tourSteps"
        [ready]="!!store.health() || !!store.failure()"
      />
      <p-button
        data-tour="health-refresh"
        label="Rafraîchir"
        icon="pi pi-refresh"
        severity="secondary"
        [outlined]="true"
        [loading]="store.loading()"
        (onClick)="store.load(null)"
      />
    </app-page-header>

    @if (store.health(); as health) {
      @if (store.failure()) {
        <p-message
          severity="warn"
          [text]="'Dernier rafraîchissement en échec : ' + store.failure()!.message"
        />
      }

      <div class="grid-2">
        <section aria-labelledby="server-title" data-tour="health-server">
          <h2 id="server-title">Serveur API</h2>
          <dl data-tour="server-heap">
            <div>
              <dt>Mémoire (tas)</dt>
              <dd>{{ health.server.heapUsedMb }} Mo / {{ health.server.heapTotalMb }} Mo</dd>
            </div>
          </dl>
          <div
            class="bar"
            [class]="'bar lvl-' + health.server.heapLevel"
            role="progressbar"
            aria-label="Mémoire du tas utilisée"
            [attr.aria-valuenow]="health.server.heapPercent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span [style.width.%]="health.server.heapPercent"></span>
          </div>
          <dl>
            <div data-tour="server-rss">
              <dt>Mémoire résidente (RSS)</dt>
              <dd>{{ health.server.rssMb }} Mo</dd>
            </div>
            <div data-tour="server-uptime">
              <dt>Uptime</dt>
              <dd>{{ health.server.uptimeSeconds | duration }}</dd>
            </div>
            <div data-tour="server-node">
              <dt>Node.js</dt>
              <dd>{{ health.server.nodeVersion }}</dd>
            </div>
            <div data-tour="server-platform">
              <dt>Plateforme</dt>
              <dd>{{ health.server.platform }}</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="db-title">
          <h2 id="db-title">Base de données</h2>
          <div class="counts">
            <app-stat-card data-tour="db-machines" label="Machines" [value]="health.database.machines" />
            <app-stat-card data-tour="db-events" label="Relevés" [value]="health.database.events" />
            <app-stat-card data-tour="db-orders" label="Ordres" [value]="health.database.repairOrders" />
            <app-stat-card
              data-tour="db-open-orders"
              label="Ordres ouverts"
              [value]="health.database.openRepairOrders"
              [tone]="health.database.openRepairOrders > 0 ? 'warn' : 'success'"
            />
            <app-stat-card data-tour="db-users" label="Utilisateurs" [value]="health.database.users" />
          </div>
        </section>
      </div>

      <section aria-labelledby="ai-title">
        <h2 id="ai-title">Modèle IA</h2>
        <app-ai-health-card data-tour="ai-card" [ai]="health.ai" />
      </section>

      <section aria-labelledby="jetsons-title">
        <h2 id="jetsons-title" data-tour="health-jetsons">Boîtiers liés ({{ health.equipped.length }})</h2>
        @if (!canReadMachines()) {
          <p class="muted">
            Constantes des boîtiers masquées : elles exigent le droit de lecture des machines.
          </p>
        }
        <div class="list">
          @for (item of health.equipped; track item.machineId) {
            <app-jetson-health-card [machine]="item" />
          } @empty {
            <app-empty-state
              icon="pi pi-microchip"
              message="Aucun boîtier n'est lié à une machine."
            />
          }
        </div>
      </section>

      @if (health.unequipped.length) {
        <section aria-labelledby="unequipped-title" data-tour="health-unequipped">
          <h2 id="unequipped-title">Machines sans boîtier ({{ health.unequipped.length }})</h2>
          @for (machine of health.unequipped; track machine.id) {
            <div class="unequipped">
              <span>
                @if (canReadMachines()) {
                  <a [routerLink]="['/machines', machine.id]">{{ machine.name }}</a>
                } @else {
                  {{ machine.name }}
                }
                <span class="muted"> · {{ machine.zone ?? 'Sans zone' }}</span>
              </span>
              <p-tag severity="warn" value="En attente de boîtier" />
            </div>
          }
        </section>
      }
    } @else if (store.failure()) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load(null)" />
    } @else {
      <app-loading-state [rows]="6" />
    }
  `,
})
export class SystemHealthPage {
  protected readonly store = inject(SystemHealthStore);
  private readonly permissions = inject(PermissionService);
  /** Heartbeats et fiches machine exigent tous deux `machine:read`. */
  protected readonly canReadMachines = this.permissions.can('machine:read');
  protected readonly tourSteps = buildSystemHealthTourSteps;

  protected readonly subtitle = computed(() => {
    const at = this.store.updatedAt();
    const base = 'Rafraîchissement automatique toutes les 10 s, onglet visible';
    return at ? `${base} · mis à jour à ${TIME.format(at)}` : base;
  });
}
