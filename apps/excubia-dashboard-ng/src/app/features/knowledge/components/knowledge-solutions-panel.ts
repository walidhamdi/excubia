import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';

/** Solutions validees d'une fiche : ajout et retrait. Presentationnel. */
@Component({
  selector: 'app-knowledge-solutions-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, InputTextModule],
  styles: `
    ol {
      margin: 0 0 0.625rem;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 0.25rem;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.375rem 0.625rem;
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
      font-size: 0.875rem;
    }
    .index {
      color: var(--p-text-muted-color);
      margin-right: 0.375rem;
      font-variant-numeric: tabular-nums;
    }
    .empty {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0 0 0.625rem;
    }
    form {
      display: flex;
      gap: 0.5rem;
    }
    form input {
      flex: 1;
      min-width: 0;
    }
  `,
  template: `
    @if (solutions().length) {
      <ol>
        @for (solution of solutions(); track $index) {
          <li>
            <span><span class="index">{{ $index + 1 }}.</span>{{ solution }}</span>
            @if (canEdit()) {
              <p-button
                icon="pi pi-trash"
                severity="danger"
                [text]="true"
                size="small"
                [disabled]="saving()"
                [ariaLabel]="'Retirer la solution ' + ($index + 1)"
                (onClick)="remove.emit($index)"
              />
            }
          </li>
        }
      </ol>
    } @else {
      <p class="empty">Aucune solution enregistrée.</p>
    }
    @if (canEdit()) {
      <form (submit)="submit($event)">
        <label for="kbNewSolution" class="p-hidden-accessible">Nouvelle solution</label>
        <input
          pInputText
          id="kbNewSolution"
          maxlength="20000"
          placeholder="Nouvelle solution…"
          [value]="draft()"
          (input)="draft.set($any($event.target).value)"
        />
        <p-button type="submit" label="Ajouter" icon="pi pi-plus" size="small" [disabled]="!canAdd()" />
      </form>
    }
  `,
})
export class KnowledgeSolutionsPanel {
  readonly solutions = input.required<readonly string[]>();
  readonly canEdit = input(false);
  readonly saving = input(false);

  readonly add = output<string>();
  readonly remove = output<number>();

  protected readonly draft = signal('');
  protected readonly canAdd = computed(() => !!this.draft().trim() && !this.saving());

  /** Le brouillon est vide des l'envoi ; en cas d'echec la notification le signale. */
  protected submit(event: Event): void {
    event.preventDefault();
    if (!this.canAdd()) return;
    this.add.emit(this.draft().trim());
    this.draft.set('');
  }
}
