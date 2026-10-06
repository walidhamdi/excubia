import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TabsModule } from 'primeng/tabs';
import { BadgeModule } from 'primeng/badge';
import { PageHeader } from '@shared/ui/page-header';
import { TourButton } from '@core/tour/tour-button';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import type { AnswerCommand, ValidationTab } from '@domain/validations/validation.model';
import { ValidationRequestCard } from '../../components/validation-request-card/validation-request-card';
import { ValidationsStore } from '../../validations.store';
import { buildValidationsTourSteps } from '../../validations-tour.steps';

interface TabDef {
  readonly id: ValidationTab;
  readonly label: string;
}

const TABS: readonly TabDef[] = [
  { id: 'PENDING', label: 'En attente' },
  { id: 'ANSWERED', label: 'Répondues' },
  { id: 'EXPIRED', label: 'Expirées' },
  { id: 'ALL', label: 'Toutes' },
];

const EMPTY_MESSAGES: Readonly<Record<ValidationTab, string>> = {
  PENDING: 'Aucune demande en attente de réponse.',
  ANSWERED: 'Aucune demande répondue.',
  EXPIRED: 'Aucune demande expirée.',
  ALL: 'Aucune demande de validation.',
};

/**
 * Demandes de validation — conteneur.
 *
 * Avec `validation:read-all` : toutes les questions posees dans la societe
 * (supervision) ; sinon seulement les miennes. On ne repond qu'aux demandes
 * dont on est destinataire (le serveur renverrait 404).
 */
@Component({
  selector: 'app-validations-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TabsModule, BadgeModule, PageHeader, TourButton, EmptyState, ErrorState, LoadingState, ValidationRequestCard],
  providers: [ValidationsStore],
  styles: `
    p-tabs {
      margin-bottom: 0.75rem;
    }
    p-tab {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      white-space: nowrap;
    }
    .list {
      display: grid;
      gap: 0.5rem;
    }
  `,
  template: `
    <app-page-header data-tour="va-header" title="Demandes de validation" [subtitle]="subtitle()">
      <app-tour-button tourId="validations" [steps]="tourSteps" [ready]="store.loaded()" />
    </app-page-header>

    <p-tabs [value]="store.tab()" (valueChange)="selectTab($event)" [scrollable]="true">
      <p-tablist>
        @for (tab of tabs; track tab.id) {
          <p-tab [value]="tab.id" [attr.data-tour]="'va-tab-' + tab.id">
            {{ tab.label }}
            <p-badge
              [value]="store.counts()[tab.id]"
              [severity]="tab.id === 'PENDING' && store.counts().PENDING ? 'warn' : 'secondary'"
            />
          </p-tab>
        }
      </p-tablist>
    </p-tabs>

    @if (store.loadFailure() && !store.entities().length) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.load(null)" />
    } @else if (!store.loaded()) {
      <app-loading-state [rows]="3" />
    } @else if (!store.rows().length) {
      <app-empty-state data-tour="va-empty" [message]="emptyMessage()" icon="pi pi-check-circle" />
    } @else {
      <div class="list" aria-live="polite">
        @for (row of store.rows(); track row.request.id) {
          <app-validation-request-card
            data-tour="va-card"
            [request]="row.request"
            [answerable]="row.answerable"
            [sending]="store.answeringId() === row.request.id"
            [failureMessage]="store.failedAnswerId() === row.request.id ? (store.failure()?.message ?? null) : null"
            (answered)="answer(row.request.id, $event)"
          />
        }
      </div>
    }
  `,
})
export class ValidationsPage {
  protected readonly store = inject(ValidationsStore);
  protected readonly tabs = TABS;
  protected readonly tourSteps = buildValidationsTourSteps;

  protected readonly subtitle = computed(() =>
    this.store.companyView()
      ? 'Toutes les questions posées aux techniciens de la société'
      : 'Les questions qui vous sont adressées',
  );
  protected readonly emptyMessage = computed(() => EMPTY_MESSAGES[this.store.tab()]);

  protected selectTab(value: string | number | undefined): void {
    if (typeof value === 'string') this.store.setTab(value as ValidationTab);
  }

  protected answer(id: string, command: AnswerCommand): void {
    void this.store.answer(id, command);
  }
}
