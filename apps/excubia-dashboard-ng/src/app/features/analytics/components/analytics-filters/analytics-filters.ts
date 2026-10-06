import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { DatePickerModule } from 'primeng/datepicker';
import { ButtonModule } from 'primeng/button';
import { PERIOD_LABELS, type AnalyticsPeriod } from '@domain/analytics/analytics-period';
import { optionsOf } from '@shared/labels';
import type { AnalyticsFilters } from '../../analytics.store';

export interface Option {
  readonly label: string;
  readonly value: string;
}

export interface FilterChange<K extends keyof AnalyticsFilters = keyof AnalyticsFilters> {
  readonly key: K;
  readonly value: AnalyticsFilters[K];
}

const PERIODS = (Object.keys(PERIOD_LABELS) as AnalyticsPeriod[]).map((value) => ({
  label: PERIOD_LABELS[value],
  value,
}));
const PRIORITIES = optionsOf('priority');

/** Barre de filtres — presentationnelle : elle emet, le store decide. */
@Component({
  selector: 'app-analytics-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, SelectModule, SelectButtonModule, DatePickerModule, ButtonModule],
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem 1rem;
      align-items: flex-end;
      padding: 0.75rem 1rem;
      margin-bottom: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 0;
    }
    label,
    .label {
      font-size: 0.6875rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
    }
    p-select,
    p-datepicker {
      width: 12rem;
      max-width: 100%;
    }
    @media (max-width: 480px) {
      .field,
      p-select,
      p-datepicker {
        width: 100%;
      }
    }
  `,
  template: `
    @let f = filters();
    <div class="field" data-tour="filter-period">
      <span class="label" id="period-label">Période</span>
      <p-selectbutton
        [options]="periods"
        optionLabel="label"
        optionValue="value"
        [allowEmpty]="false"
        size="small"
        ariaLabelledBy="period-label"
        [ngModel]="f.period"
        (ngModelChange)="emit('period', $event)"
      />
    </div>

    @if (f.period === 'custom') {
      <div class="field">
        <label for="filter-from">Du</label>
        <p-datepicker
          inputId="filter-from"
          dateFormat="dd/mm/yy"
          [showIcon]="true"
          [showClear]="true"
          [maxDate]="f.customTo ?? today"
          appendTo="body"
          [ngModel]="f.customFrom"
          (ngModelChange)="emit('customFrom', $event)"
        />
      </div>
      <div class="field">
        <label for="filter-to">Au</label>
        <p-datepicker
          inputId="filter-to"
          dateFormat="dd/mm/yy"
          [showIcon]="true"
          [showClear]="true"
          [minDate]="f.customFrom"
          [maxDate]="today"
          appendTo="body"
          [ngModel]="f.customTo"
          (ngModelChange)="emit('customTo', $event)"
        />
      </div>
    }

    <div class="field" data-tour="filter-zone">
      <label for="filter-zone">Zone</label>
      <p-select
        inputId="filter-zone"
        [options]="zoneOptions()"
        optionLabel="label"
        optionValue="value"
        placeholder="Toutes"
        [showClear]="true"
        appendTo="body"
        [ngModel]="f.zone"
        (ngModelChange)="emit('zone', $event)"
      />
    </div>

    <div class="field" data-tour="filter-machine">
      <label for="filter-machine">Machine</label>
      <p-select
        inputId="filter-machine"
        [options]="machineOptions()"
        optionLabel="label"
        optionValue="value"
        placeholder="Toutes"
        [filter]="true"
        [showClear]="true"
        appendTo="body"
        [ngModel]="f.machineId"
        (ngModelChange)="emit('machineId', $event)"
      />
    </div>

    @if (userOptions().length) {
      <div class="field" data-tour="filter-user">
        <label for="filter-user">Technicien</label>
        <p-select
          inputId="filter-user"
          [options]="userOptions()"
          optionLabel="label"
          optionValue="value"
          placeholder="Tous"
          [filter]="true"
          [showClear]="true"
          appendTo="body"
          [ngModel]="f.userId"
          (ngModelChange)="emit('userId', $event)"
        />
      </div>
    }

    <div class="field" data-tour="filter-priority">
      <label for="filter-priority">Priorité</label>
      <p-select
        inputId="filter-priority"
        [options]="priorities"
        optionLabel="label"
        optionValue="value"
        placeholder="Toutes"
        [showClear]="true"
        appendTo="body"
        [ngModel]="f.priority"
        (ngModelChange)="emit('priority', $event)"
      />
    </div>

    @if (hasEntityFilter()) {
      <p-button
        data-tour="filter-clear"
        label="Effacer les filtres"
        icon="pi pi-filter-slash"
        size="small"
        [text]="true"
        (onClick)="cleared.emit()"
      />
    }
  `,
})
export class AnalyticsFiltersBar {
  readonly filters = input.required<AnalyticsFilters>();
  readonly zoneOptions = input<Option[]>([]);
  readonly machineOptions = input<Option[]>([]);
  readonly userOptions = input<Option[]>([]);
  readonly hasEntityFilter = input(false);
  readonly changed = output<FilterChange>();
  readonly cleared = output<void>();

  protected readonly periods = PERIODS;
  protected readonly priorities = PRIORITIES;
  protected readonly today = new Date();

  /** Appele depuis un gestionnaire d'evenement, pas pendant le rendu. */
  protected emit<K extends keyof AnalyticsFilters>(key: K, value: AnalyticsFilters[K]): void {
    this.changed.emit({ key, value: value ?? (null as AnalyticsFilters[K]) } as FilterChange);
  }
}
