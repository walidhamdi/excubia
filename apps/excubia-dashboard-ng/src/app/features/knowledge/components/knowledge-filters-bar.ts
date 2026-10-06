import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import type { KnowledgeFilterOptions, KnowledgeFilters } from '@domain/knowledge/knowledge.model';

export interface KnowledgeFilterChange {
  readonly key: keyof KnowledgeFilters;
  readonly value: string | null;
}

/**
 * Filtres serveur — presentationnel. Le code erreur est une egalite stricte
 * cote serveur : il s'applique a la validation (Entree, sortie du champ),
 * pas a chaque frappe, pour ne pas lancer une requete par caractere.
 */
@Component({
  selector: 'app-knowledge-filters-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, InputTextModule, SelectModule],
  styles: `
    :host {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
      align-items: flex-end;
      margin-bottom: 0.875rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      flex: 1 1 12rem;
      min-width: 0;
    }
    label {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    <div class="field" data-tour="kb-filter-brand">
      <label for="kbFilterBrand">Marque</label>
      <p-select
        inputId="kbFilterBrand"
        [options]="brandOptions()"
        [ngModel]="filters().brand"
        (ngModelChange)="changed.emit({ key: 'brand', value: $event })"
        placeholder="Toutes les marques"
        [showClear]="true"
        appendTo="body"
        styleClass="w-full"
      />
    </div>
    <div class="field" data-tour="kb-filter-type">
      <label for="kbFilterType">Modèle de machine</label>
      <p-select
        inputId="kbFilterType"
        [options]="typeOptions()"
        [ngModel]="filters().machineType"
        (ngModelChange)="changed.emit({ key: 'machineType', value: $event })"
        placeholder="Tous les modèles"
        [showClear]="true"
        appendTo="body"
        styleClass="w-full"
      />
    </div>
    <div class="field" data-tour="kb-filter-code">
      <label for="kbFilterCode">Code erreur (exact)</label>
      <input
        pInputText
        id="kbFilterCode"
        type="search"
        placeholder="4523"
        [value]="filters().errorCode ?? ''"
        (change)="changed.emit({ key: 'errorCode', value: $any($event.target).value })"
      />
    </div>
    <p-button
      data-tour="kb-filter-reset"
      label="Réinitialiser"
      icon="pi pi-filter-slash"
      severity="secondary"
      [outlined]="true"
      [disabled]="!active()"
      (onClick)="reset.emit()"
    />
  `,
})
export class KnowledgeFiltersBar {
  readonly filters = input.required<KnowledgeFilters>();
  readonly options = input.required<KnowledgeFilterOptions>();
  readonly active = input(false);

  readonly changed = output<KnowledgeFilterChange>();
  readonly reset = output<void>();

  protected readonly brandOptions = computed(() => [...this.options().brands]);
  protected readonly typeOptions = computed(() => [...this.options().machineTypes]);
}
