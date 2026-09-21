import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { SelectModule } from 'primeng/select';
import { FormsModule } from '@angular/forms';
import type { CompanyRef } from '@core/models/company-ref.model';

/**
 * Selecteur de societe — composant PUREMENT presentationnel.
 *
 * Ni Store, ni HTTP, ni facade : il recoit une liste et emet un choix. Il est
 * donc testable sans infrastructure, et reutilisable ailleurs (un assistant de
 * creation, par exemple) sans rien entrainer avec lui.
 */
@Component({
  selector: 'app-company-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectModule, FormsModule],
  template: `
    <p-select
      [options]="options()"
      [ngModel]="selectedId()"
      (ngModelChange)="selected.emit($event)"
      optionLabel="name"
      optionValue="id"
      placeholder="Toutes les societes"
      [showClear]="true"
      appendTo="body"
      [style]="{ minWidth: '14rem' }"
    />
  `,
})
export class CompanySwitcher {
  readonly companies = input.required<readonly CompanyRef[]>();
  readonly selectedId = input<string | null>(null);
  readonly selected = output<string | null>();

  /**
   * Le domaine expose des collections immuables ; l'API de `p-select` attend un
   * tableau mutable. On copie a la frontiere plutot que de relacher le typage
   * du domaine — le cout est negligeable (liste de societes) et l'immuabilite
   * reste garantie partout ailleurs.
   */
  protected readonly options = computed(() => [...this.companies()]);
}
