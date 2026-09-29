import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';

/** Liste ou section vide — dit POURQUOI c'est vide, pas seulement que ca l'est. */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      padding: 2rem 1rem;
      text-align: center;
      color: var(--p-text-muted-color);
      font-size: 0.875rem;
    }
    i {
      font-size: 1.5rem;
      display: block;
      margin-bottom: 0.5rem;
    }
  `,
  template: `<i [class]="icon()" aria-hidden="true"></i>{{ message() }}<ng-content />`,
})
export class EmptyState {
  readonly message = input.required<string>();
  readonly icon = input('pi pi-inbox');
}

/** Echec de chargement, avec relance. Le message vient de `ApiFailure` (deja sur). */
@Component({
  selector: 'app-error-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule],
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding: 1.5rem 1rem;
      color: var(--p-red-500);
      font-size: 0.875rem;
    }
  `,
  template: `
    <span role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ message() }}</span>
    <p-button label="Réessayer" size="small" severity="secondary" [outlined]="true" (onClick)="retry.emit()" />
  `,
})
export class ErrorState {
  readonly message = input.required<string>();
  readonly retry = output<void>();
}

/** Squelette de chargement : N lignes, sans animation couteuse au-dela de PrimeNG. */
@Component({
  selector: 'app-loading-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkeletonModule],
  styles: `
    :host {
      display: grid;
      gap: 0.5rem;
      padding: 0.5rem 0;
    }
  `,
  template: `
    @for (row of rowsArray(); track $index) {
      <p-skeleton height="2rem" />
    }
  `,
})
export class LoadingState {
  readonly rows = input(4);
  protected readonly rowsArray = computed(() => Array.from({ length: this.rows() }));
}
