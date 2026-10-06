import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { PermissionService } from '@core/permissions/permission.service';
import { TourButton } from '@core/tour/tour-button';
import { PageHeader } from '@shared/ui/page-header';
import { ErrorState } from '@shared/ui/state-views';
import type { KnowledgeDraft } from '@domain/knowledge/knowledge.model';
import { KnowledgeStore } from '../../knowledge.store';
import { KnowledgeTable } from '../../components/knowledge-table';
import { KnowledgeFiltersBar, type KnowledgeFilterChange } from '../../components/knowledge-filters-bar';
import { KnowledgeEditorDialog } from '../../components/knowledge-editor-dialog';
import { buildKnowledgeTourSteps } from '../../knowledge-tour.steps';

/**
 * Base de connaissances — conteneur. Une base par societe : la page suit le
 * selecteur de societe comme les autres ecrans.
 */
@Component({
  selector: 'app-knowledge-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, PageHeader, ErrorState, KnowledgeTable, KnowledgeFiltersBar, KnowledgeEditorDialog, TourButton],
  providers: [KnowledgeStore],
  template: `
    <app-page-header title="Base de connaissances" [subtitle]="subtitle()">
      <app-tour-button tourId="knowledge" [steps]="tourSteps" [ready]="tourReady()" />
      @if (canCreate()) {
        <p-button data-tour="kb-create" label="Nouvelle fiche" icon="pi pi-plus" (onClick)="openEditor()" />
      }
    </app-page-header>

    <app-knowledge-filters-bar
      [filters]="store.filters()"
      [options]="store.options()"
      [active]="store.hasFilters()"
      (changed)="applyFilter($event)"
      (reset)="store.resetFilters()"
    />

    @if (store.listFailure(); as failure) {
      <app-error-state [message]="failure.message" (retry)="store.reload()" />
    } @else {
      <app-knowledge-table
        data-tour="kb-table"
        [entries]="store.entities()"
        [loading]="store.loading()"
        [emptyMessage]="store.hasFilters() ? 'Aucune fiche ne correspond à ces filtres.' : 'Aucune fiche dans la base.'"
      />
    }

    <app-knowledge-editor-dialog
      [visible]="editorOpen()"
      [saving]="store.saving()"
      [failureMessage]="store.failure()?.message ?? null"
      (submitted)="create($event)"
      (close)="editorOpen.set(false)"
    />
  `,
})
export class KnowledgePage {
  protected readonly store = inject(KnowledgeStore);
  protected readonly canCreate = inject(PermissionService).can('knowledge:create');

  protected readonly editorOpen = signal(false);

  protected readonly tourSteps = buildKnowledgeTourSteps;
  /**
   * Visite prete apres le PREMIER chargement (ou son echec). Le chargement part
   * d'un effet : `loading` vaut encore `false` au premier rendu, d'ou le
   * passage par « a ete vu en cours ».
   */
  protected readonly tourReady = signal(false);

  constructor() {
    let loadSeen = false;
    effect(() => {
      if (this.store.loading()) loadSeen = true;
      else if (loadSeen || this.store.listFailure()) this.tourReady.set(true);
    });
  }

  protected readonly subtitle = computed(() => {
    const count = this.store.entities().length;
    return `${count} fiche${count > 1 ? 's' : ''}${this.store.hasFilters() ? ' (filtrées)' : ''}`;
  });

  protected openEditor(): void {
    this.store.clearFailure();
    this.editorOpen.set(true);
  }

  protected applyFilter(change: KnowledgeFilterChange): void {
    this.store.setFilter(change.key, change.value);
  }

  protected async create(draft: KnowledgeDraft): Promise<void> {
    if (await this.store.create(draft)) this.editorOpen.set(false);
  }
}
