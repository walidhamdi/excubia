import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { SelectButtonModule } from 'primeng/selectbutton';
import { MultiSelectModule } from 'primeng/multiselect';
import { of, startWith, switchMap } from 'rxjs';
import { CHANNEL_LABELS, ESCALATION_CHANNELS, type Recipient } from '@domain/escalation/escalation.model';
import { MAX_ATTEMPTS, MAX_DELAY_MINUTES, MAX_RANK, type LevelForm } from './level-form';

const CHANNEL_OPTIONS = ESCALATION_CHANNELS.map((value) => ({ value, label: CHANNEL_LABELS[value] }));

/**
 * Champs d'un niveau d'escalade — presentationnel, partage par le dialogue de
 * regle (niveaux en liste) et le dialogue de niveau (edition unitaire).
 * Le formulaire appartient au parent ; ce composant ne fait que l'afficher.
 */
@Component({
  selector: 'app-level-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, InputTextModule, CheckboxModule, SelectButtonModule, MultiSelectModule],
  styles: `
    :host {
      display: grid;
      gap: 0.625rem;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 9rem 8rem;
      gap: 0.625rem;
    }
    .row.with-rank {
      grid-template-columns: 5rem 1fr 9rem 8rem;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.8125rem;
    }
    @media (max-width: 480px) {
      .row,
      .row.with-rank {
        grid-template-columns: 1fr;
      }
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 0;
    }
    label,
    .field-label {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .warn {
      font-size: 0.75rem;
      color: var(--p-amber-600);
    }
    input[type='number'] {
      width: 100%;
    }
  `,
  template: `
    <ng-container [formGroup]="form()">
      <div class="row" [class.with-rank]="showRank()">
        @if (showRank()) {
          <div class="field">
            <label [for]="prefix() + '-rank'">Rang</label>
            <input pInputText type="number" [id]="prefix() + '-rank'" formControlName="level" min="1" [max]="maxRank" />
          </div>
        }
        <div class="field">
          <label [for]="prefix() + '-name'">Nom du niveau</label>
          <input pInputText [id]="prefix() + '-name'" formControlName="name" [placeholder]="namePlaceholder()" />
        </div>
        <div class="field">
          <label [for]="prefix() + '-delay'">Attente de réponse (min)</label>
          <input
            pInputText
            type="number"
            [id]="prefix() + '-delay'"
            formControlName="delayMinutes"
            min="0"
            [max]="maxDelay"
          />
        </div>
        <div class="field">
          <label [for]="prefix() + '-attempts'">Nombre d'alertes</label>
          <input
            pInputText
            type="number"
            [id]="prefix() + '-attempts'"
            formControlName="maxAttempts"
            min="1"
            [max]="maxAttempts"
          />
        </div>
      </div>
      <span class="hint">
        Après chaque alerte de ce niveau, on attend ce délai : sans réponse, le niveau est réalerté tant qu'il
        lui reste des alertes, puis l'escalade passe au niveau suivant.
      </span>
      @if (form().controls.level.invalid && form().controls.level.touched) {
        <span class="error" role="alert">Rang entre 1 et {{ maxRank }}.</span>
      }
      @if (form().controls.delayMinutes.invalid && form().controls.delayMinutes.touched) {
        <span class="error" role="alert">Délai entre 0 et {{ maxDelay }} minutes (0 = immédiat).</span>
      }
      @if (form().controls.maxAttempts.invalid && form().controls.maxAttempts.touched) {
        <span class="error" role="alert">Entre 1 et {{ maxAttempts }} alertes.</span>
      }
      <div class="check">
        <p-checkbox [inputId]="prefix() + '-remind'" formControlName="remindPrevious" [binary]="true" />
        <label [for]="prefix() + '-remind'">Relancer les niveaux précédents à chaque alerte</label>
      </div>

      <div class="field">
        <span class="field-label" [id]="prefix() + '-channels'">Canaux</span>
        <p-selectbutton
          formControlName="channels"
          [options]="channelOptions"
          optionLabel="label"
          optionValue="value"
          [multiple]="true"
          [ariaLabelledBy]="prefix() + '-channels'"
          size="small"
        />
        @if (!channels().length) {
          <span class="warn">Aucun canal : ce niveau ne préviendra personne.</span>
        }
      </div>

      <div class="field">
        <label [for]="prefix() + '-users'">Destinataires</label>
        @if (recipientsUnavailable()) {
          <span class="warn">
            Liste du personnel inaccessible (permission « Voir le personnel » requise) : les destinataires
            actuels sont conservés.
          </span>
        } @else if (!recipients().length) {
          <span class="warn">Aucun compte dans cette société — créez du personnel depuis la page Personnel.</span>
        } @else {
          <p-multiselect
            formControlName="userIds"
            [inputId]="prefix() + '-users'"
            [options]="recipientOptions()"
            optionLabel="name"
            optionValue="id"
            [filter]="true"
            filterPlaceHolder="Rechercher"
            display="chip"
            placeholder="Choisir les destinataires"
            appendTo="body"
            [fluid]="true"
          />
          @if (!userIds().length) {
            <span class="warn">Aucun destinataire : ce niveau ne préviendra personne.</span>
          }
        }
      </div>
    </ng-container>
  `,
})
export class LevelFields {
  readonly form = input.required<LevelForm>();
  /** Prefixe d'identifiants, unique par niveau affiche. */
  readonly prefix = input.required<string>();
  /** Destinataires proposes en priorite (personnel de la zone de la regle). */
  readonly recipients = input<readonly Recipient[]>([]);
  /** Tout le personnel : un destinataire deja choisi hors de la zone reste visible et retirable. */
  readonly allRecipients = input<readonly Recipient[]>([]);
  readonly recipientsUnavailable = input(false);
  /** Le rang est saisi dans le dialogue de niveau ; dans la regle, c'est la position. */
  readonly showRank = input(false);
  readonly namePlaceholder = input('Niveau 1');

  protected readonly channelOptions = CHANNEL_OPTIONS;
  protected readonly maxDelay = MAX_DELAY_MINUTES;
  protected readonly maxRank = MAX_RANK;
  protected readonly maxAttempts = MAX_ATTEMPTS;

  private readonly value = toSignal(
    toObservable(this.form).pipe(
      switchMap((form) => (form ? form.valueChanges.pipe(startWith(form.getRawValue())) : of(null))),
    ),
  );
  protected readonly channels = computed(() => this.value()?.channels ?? []);
  protected readonly userIds = computed(() => this.value()?.userIds ?? []);

  protected readonly recipientOptions = computed(() => {
    const options = [...this.recipients()];
    const shown = new Set(options.map((recipient) => recipient.id));
    const selected = new Set(this.userIds());
    for (const recipient of this.allRecipients()) {
      if (selected.has(recipient.id) && !shown.has(recipient.id)) options.push(recipient);
    }
    return options;
  });
}
