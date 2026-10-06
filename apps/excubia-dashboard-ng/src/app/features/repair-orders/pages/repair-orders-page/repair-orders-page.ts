import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { PageHeader } from '@shared/ui/page-header';
import { TourButton } from '@core/tour/tour-button';
import { ErrorState } from '@shared/ui/state-views';
import { optionsOf, present } from '@shared/labels';
import { exportCsv } from '@shared/export/csv-export';
import { GroupedOrdersTable } from '../../components/grouped-orders-table/grouped-orders-table';
import { FlatOrdersTable } from '../../components/flat-orders-table/flat-orders-table';
import { RepairOrdersStore } from '../../repair-orders.store';
import { buildRepairOrdersTourSteps } from '../../repair-orders-tour.steps';
import { parseListQuery, toListParams, type OrdersListQuery, type OrdersView } from '../../repair-orders-query';

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Ordres de reparation — conteneur.
 *
 * Les filtres vivent dans l'URL (`?status=&priority=&q=&page=&size=&view=`),
 * lus via `withComponentInputBinding` : recharger ou partager le lien redonne
 * le meme ecran. Chaque changement de filtre est une navigation `replaceUrl`,
 * pour ne pas remplir l'historique d'une entree par frappe.
 *
 * Le detail est une route enfant (`/repair-orders/:id`) affichee en dialogue
 * au-dessus de la liste : elle herite de ce store, et le ferme en gardant les
 * filtres.
 */
@Component({
  selector: 'app-repair-orders-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterOutlet,
    ButtonModule,
    SelectModule,
    SelectButtonModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    PageHeader,
    TourButton,
    ErrorState,
    GroupedOrdersTable,
    FlatOrdersTable,
  ],
  providers: [RepairOrdersStore],
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
      align-items: center;
    }
    .toolbar p-iconfield {
      flex: 1 1 16rem;
    }
    .toolbar input {
      width: 100%;
    }
    .toolbar p-select {
      min-width: 11rem;
    }
    .totals {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.5rem;
    }
    @media (max-width: 480px) {
      .toolbar p-select {
        flex: 1 1 100%;
      }
    }
  `,
  template: `
    <app-page-header title="Ordres de réparation" [subtitle]="subtitle()">
      <span id="orders-view-label" class="p-hidden-accessible">Mode d'affichage</span>
      <app-tour-button tourId="repair-orders" [steps]="tourSteps" [ready]="tourReady()" />
      <p-selectbutton
        data-tour="ro-view"
        [options]="viewOptions"
        optionLabel="label"
        optionValue="value"
        [allowEmpty]="false"
        [ngModel]="query().view"
        (ngModelChange)="setView($event)"
        ariaLabelledBy="orders-view-label"
      />
      @if (query().view === 'flat') {
        <p-button
          data-tour="ro-export"
          icon="pi pi-file-export"
          label="CSV"
          severity="secondary"
          [outlined]="true"
          [disabled]="!store.flatRows().length"
          (onClick)="exportFlat()"
        />
      }
      <p-button
        data-tour="ro-refresh"
        icon="pi pi-refresh"
        severity="secondary"
        [text]="true"
        ariaLabel="Actualiser"
        (onClick)="store.refresh(false)"
      />
    </app-page-header>

    <div class="toolbar" role="search">
      <p-iconfield data-tour="ro-search">
        <p-inputicon styleClass="pi pi-search" />
        <input
          pInputText
          type="search"
          placeholder="Machine, zone, problème, code erreur…"
          aria-label="Rechercher un ordre"
          [ngModel]="searchText()"
          (ngModelChange)="searchText.set($event)"
        />
      </p-iconfield>
      <p-select
        [options]="statusOptions"
        optionLabel="label"
        optionValue="value"
        placeholder="Tous les statuts"
        data-tour="ro-status"
        [showClear]="true"
        ariaLabel="Filtrer par statut"
        [ngModel]="query().status"
        (ngModelChange)="navigate({ status: $event ?? null, page: 0 })"
      />
      <p-select
        [options]="priorityOptions"
        optionLabel="label"
        optionValue="value"
        placeholder="Toutes priorités"
        data-tour="ro-priority"
        [showClear]="true"
        ariaLabel="Filtrer par priorité"
        [ngModel]="query().priority"
        (ngModelChange)="navigate({ priority: $event ?? null, page: 0 })"
      />
    </div>

    @if (query().view === 'grouped') {
      @if (store.groupedFailure() && !store.grouped()) {
        <app-error-state [message]="store.groupedFailure()!.message" (retry)="store.refresh(false)" />
      } @else {
        <app-grouped-orders-table
          data-tour="ro-grouped"
          [page]="store.grouped()"
          [loading]="store.groupedLoading()"
          [expandedKeys]="store.expandedKeys()"
          [machineOrders]="store.machineOrders()"
          (toggle)="store.toggle($event)"
          (pageChange)="navigate($event)"
        />
      }
    } @else {
      @if (store.flatFailure() && !store.entities().length) {
        <app-error-state [message]="store.flatFailure()!.message" (retry)="store.refresh(false)" />
      } @else {
        <div class="totals" data-tour="ro-flat">{{ store.flatRows().length }} ordre(s) affiché(s)</div>
        <app-flat-orders-table [rows]="store.flatRows()" [loading]="store.flatLoading()" />
      }
    }

    <router-outlet />
  `,
})
export class RepairOrdersPage {
  protected readonly store = inject(RepairOrdersStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  // Parametres d'URL, lies par `withComponentInputBinding`.
  readonly view = input<string>();
  readonly status = input<string>();
  readonly priority = input<string>();
  readonly q = input<string>();
  readonly page = input<string>();
  readonly size = input<string>();

  protected readonly query = computed(() =>
    parseListQuery({
      view: this.view(),
      status: this.status(),
      priority: this.priority(),
      q: this.q(),
      page: this.page(),
      size: this.size(),
    }),
  );

  /** Saisie locale ; suit l'URL quand elle change d'ailleurs (retour arriere, lien). */
  protected readonly searchText = linkedSignal(() => this.query().search);

  protected readonly viewOptions = [
    { label: 'Par machine', value: 'grouped' },
    { label: 'Liste', value: 'flat' },
  ];
  protected readonly statusOptions = optionsOf('ticket');
  protected readonly priorityOptions = optionsOf('priority');
  protected readonly tourSteps = buildRepairOrdersTourSteps;

  /** Vrai une fois la vue courante chargee (ou en echec) : les etapes visent ses lignes. */
  protected readonly tourReady = computed(() =>
    this.query().view === 'grouped'
      ? (!!this.store.grouped() && !this.store.groupedLoading()) || !!this.store.groupedFailure()
      : (this.store.flatStatus() !== undefined && !this.store.flatLoading()) || !!this.store.flatFailure(),
  );

  protected readonly subtitle = computed(() => {
    if (this.query().view === 'flat') return `${this.store.entities().length} ordre(s) chargé(s)`;
    const grouped = this.store.grouped();
    return grouped ? `${grouped.totalOrders} ordre(s) sur ${grouped.totalGroups} machine(s)` : null;
  });

  constructor() {
    this.store.syncQuery(this.query);

    toObservable(this.searchText)
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) => {
        if (search.trim() !== this.query().search.trim()) this.navigate({ search, page: 0 });
      });
  }

  protected setView(view: OrdersView): void {
    this.navigate({ view, page: 0 });
  }

  protected navigate(patch: Partial<OrdersListQuery>): void {
    const next = { ...this.query(), ...patch };
    void this.router.navigate([], { relativeTo: this.route, queryParams: toListParams(next), replaceUrl: true });
  }

  protected exportFlat(): void {
    exportCsv(`ordres-reparation-${new Date().toISOString().slice(0, 10)}`, [
      {
        name: 'Ordres',
        columns: ['Machine', 'Zone', 'Code', 'Description', 'Priorité', 'Statut', 'Technicien', 'Créé le', 'Résolu le'],
        rows: this.store.flatRows().map((order) => [
          order.machineName,
          order.zone,
          order.errorCode,
          order.description,
          present('priority', order.priority).label,
          present('ticket', order.status).label,
          order.assigneeName,
          new Date(order.createdAt).toLocaleString('fr-FR'),
          order.resolvedAt ? new Date(order.resolvedAt).toLocaleString('fr-FR') : null,
        ]),
      },
    ]);
  }
}
