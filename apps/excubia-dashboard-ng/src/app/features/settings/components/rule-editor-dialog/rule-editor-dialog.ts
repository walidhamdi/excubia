import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { optionsOf } from '@shared/labels';
import {
  describeLadder,
  type EscalationRule,
  type Recipient,
  type SaveRuleCommand,
} from '@domain/escalation/escalation.model';
import { eligibleRecipients } from '../../escalation-view';
import { LevelFields } from '../level-fields/level-fields';
import { MAX_LEVELS, createLevelForm, levelDraftOf, type LevelForm } from '../level-fields/level-form';

export interface MachineOption {
  readonly label: string;
  readonly value: string;
}

/**
 * Creation / modification d'une regle ET de ses niveaux — presentationnel.
 *
 * Les niveaux se saisissent ici, dans le meme geste que la regle : le serveur
 * ecrit les deux dans une transaction, et une regle creee sans niveau est une
 * regle qui ne previent personne. Le rang de chaque niveau est sa position.
 */
@Component({
  selector: 'app-rule-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    MessageModule,
    TagModule,
    LevelFields,
  ],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.875rem;
      min-width: 0;
    }
    label,
    .field-label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
    }
    .grid.dimmed {
      opacity: 0.55;
    }
    @media (max-width: 640px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .checks {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.875rem;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .ladder {
      font-size: 0.8125rem;
      font-weight: 600;
      margin-top: 0.375rem;
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .levels-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding-top: 0.875rem;
      border-top: 1px solid var(--p-content-border-color);
      margin-bottom: 0.25rem;
    }
    h3 {
      font-size: 0.875rem;
      margin: 0;
    }
    .level {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      padding: 0.75rem;
      margin-top: 0.625rem;
    }
    .level-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.5rem;
    }
    .warn {
      font-size: 0.8125rem;
      color: var(--p-amber-600);
      margin-top: 0.5rem;
    }
    p-message {
      display: block;
      margin-top: 0.75rem;
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '46rem', maxWidth: 'calc(100vw - 1rem)' }"
      [header]="rule() ? 'Modifier « ' + rule()!.name + ' »' : 'Ajouter une règle d’escalade'"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="ruleName">Nom de la règle</label>
          <input pInputText id="ruleName" formControlName="name" placeholder="Escalade Zone A — critique" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="error" role="alert">Le nom est obligatoire (255 caractères au maximum).</span>
          }
        </div>

        <div class="field">
          <label for="ruleMachine">Machine ciblée (prioritaire sur les critères)</label>
          <p-select
            inputId="ruleMachine"
            formControlName="machineId"
            [options]="machineList()"
            optionLabel="label"
            optionValue="value"
            [filter]="true"
            [showClear]="true"
            placeholder="Aucune : appliquer les critères ci-dessous"
            appendTo="body"
            [fluid]="true"
          />
          @if (targetsMachine()) {
            <span class="hint">Les critères ci-dessous sont vidés et ignorés tant qu'une machine est désignée.</span>
          }
        </div>

        <div class="grid" [class.dimmed]="targetsMachine()">
          <div class="field">
            <label for="ruleZone">Zone (vide = toutes)</label>
            <p-select
              inputId="ruleZone"
              formControlName="zone"
              [options]="zoneList()"
              [editable]="true"
              [showClear]="true"
              placeholder="Toutes zones"
              appendTo="body"
              [fluid]="true"
            />
          </div>
          <div class="field">
            <label for="ruleBrand">Marque</label>
            <input pInputText id="ruleBrand" formControlName="brand" placeholder="KOMAX" />
          </div>
          <div class="field">
            <label for="ruleType">Type de machine</label>
            <input pInputText id="ruleType" formControlName="machineType" placeholder="Cut & Strip" />
          </div>
        </div>

        <div class="field">
          <label for="rulePriority">Priorité des ordres visés</label>
          <p-select
            inputId="rulePriority"
            formControlName="priority"
            [options]="priorityOptions"
            optionLabel="label"
            optionValue="value"
            [showClear]="true"
            placeholder="Toutes priorités"
            appendTo="body"
            [fluid]="true"
          />
        </div>

        <div class="checks">
          <div class="check">
            <p-checkbox inputId="ruleDefault" formControlName="isDefault" [binary]="true" />
            <label for="ruleDefault">Règle par défaut — utilisée quand aucune autre ne correspond</label>
          </div>
          <div class="check">
            <p-checkbox inputId="ruleActive" formControlName="isActive" [binary]="true" />
            <label for="ruleActive">Active — une règle inactive n'est jamais retenue</label>
          </div>
        </div>

        <div class="levels-head">
          <h3>Niveaux d'escalade</h3>
          <p-button
            label="Niveau"
            icon="pi pi-plus"
            size="small"
            severity="secondary"
            [outlined]="true"
            [disabled]="levelCount() >= maxLevels"
            (onClick)="addLevel()"
          />
        </div>
        <div class="hint">
          Le niveau 1 est alerté dès l'ouverture de l'ordre. Sans prise en charge, chaque niveau est réalerté
          après son attente autant de fois que prévu, puis l'escalade passe au niveau suivant. Une prise en
          charge par un technicien, ou « Je m'en occupe » d'un responsable, arrête l'escalade.
        </div>
        @if (ladderSummary(); as summary) {
          <div class="ladder" aria-live="polite">{{ summary }}</div>
        }

        @if (!levelCount()) {
          <div class="warn" role="status">Aucun niveau — cette règle ne notifiera personne.</div>
        }

        @for (level of levelForms(); track level; let index = $index) {
          <div class="level">
            <div class="level-head">
              <p-tag [value]="'N' + (index + 1)" severity="info" />
              <p-button
                icon="pi pi-times"
                size="small"
                severity="danger"
                [text]="true"
                [ariaLabel]="'Retirer le niveau ' + (index + 1)"
                (onClick)="removeLevel(index)"
              />
            </div>
            <app-level-fields
              [form]="level"
              [prefix]="'rule-level-' + index"
              [recipients]="eligible()"
              [allRecipients]="recipients()"
              [recipientsUnavailable]="recipientsUnavailable()"
              [namePlaceholder]="'Niveau ' + (index + 1)"
            />
          </div>
        }

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            [label]="rule() ? 'Enregistrer' : 'Créer'"
            [loading]="saving()"
            [disabled]="saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class RuleEditorDialog {
  readonly visible = input.required<boolean>();
  readonly rule = input<EscalationRule | null>(null);
  readonly machineOptions = input<readonly MachineOption[]>([]);
  readonly zoneOptions = input<readonly string[]>([]);
  readonly recipients = input<readonly Recipient[]>([]);
  readonly recipientsUnavailable = input(false);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<SaveRuleCommand>();
  readonly close = output<void>();

  protected readonly priorityOptions = optionsOf('priority');
  protected readonly maxLevels = MAX_LEVELS;

  protected readonly levels = new FormArray<LevelForm>([]);
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(255)] }),
    machineId: new FormControl<string | null>(null),
    zone: new FormControl<string | null>(null, Validators.maxLength(255)),
    brand: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(255)] }),
    machineType: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(255)] }),
    priority: new FormControl<string | null>(null),
    isDefault: new FormControl(false, { nonNullable: true }),
    isActive: new FormControl(true, { nonNullable: true }),
    levels: this.levels,
  });

  /** Le FormArray n'est pas un signal : on publie ses controles a chaque ajout / retrait. */
  protected readonly levelForms = signal<readonly LevelForm[]>([]);
  protected readonly levelCount = computed(() => this.levelForms().length);
  /** Les composants PrimeNG attendent des tableaux mutables : copie a la frontiere. */
  protected readonly machineList = computed(() => [...this.machineOptions()]);
  protected readonly zoneList = computed(() => [...this.zoneOptions()]);
  private readonly zone = signal<string | null>(null);
  protected readonly targetsMachine = signal(false);
  protected readonly eligible = computed(() => eligibleRecipients(this.recipients(), this.zone()));
  private readonly levelValues = signal<readonly { name?: string; delayMinutes?: number; maxAttempts?: number }[]>([]);
  protected readonly ladderSummary = computed(() =>
    describeLadder(
      this.levelValues().map((level) => ({
        name: level.name ?? '',
        delayMinutes: Number(level.delayMinutes ?? 0),
        maxAttempts: Number(level.maxAttempts ?? 1),
      })),
    ),
  );

  constructor() {
    // Reinitialise a chaque OUVERTURE, depuis la regle editee (ou a vide).
    effect(() => {
      if (!this.visible()) return;
      const rule = untracked(this.rule);
      untracked(() => this.reset(rule));
    });
    this.form.controls.zone.valueChanges.pipe(takeUntilDestroyed()).subscribe((zone) => this.zone.set(zone));
    this.form.controls.machineId.valueChanges.pipe(takeUntilDestroyed()).subscribe((machineId) => {
      this.targetsMachine.set(!!machineId);
      // Une regle machine ne s'apparie pas par criteres : les garder les
      // enregistrerait quand meme, et la regle paraitrait viser une zone.
      if (machineId) {
        this.form.patchValue({ zone: null, brand: '', machineType: '', priority: null });
      }
    });
    this.levels.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.levelValues.set(this.levels.getRawValue()));
  }

  protected addLevel(): void {
    const rank = this.levels.length + 1;
    this.levels.push(createLevelForm({ name: `Niveau ${rank}`, level: rank, delayMinutes: 10 }));
    this.levelForms.set([...this.levels.controls]);
  }

  protected removeLevel(index: number): void {
    this.levels.removeAt(index);
    this.levelForms.set([...this.levels.controls]);
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({
      name: value.name,
      machineId: value.machineId,
      zone: value.zone,
      brand: value.brand,
      machineType: value.machineType,
      priority: value.priority,
      isDefault: value.isDefault,
      isActive: value.isActive,
      levels: this.levels.controls.map(levelDraftOf),
    });
  }

  private reset(rule: EscalationRule | null): void {
    // Vider AVANT le reset : un reset remettrait a null l'`id` des niveaux
    // existants, que le serveur recreerait alors au lieu de les modifier.
    this.levels.clear();
    this.form.reset({
      name: rule?.name ?? '',
      machineId: rule?.machineId ?? null,
      zone: rule?.zone ?? null,
      brand: rule?.brand ?? '',
      machineType: rule?.machineType ?? '',
      priority: rule?.priority ?? null,
      isDefault: rule?.isDefault ?? false,
      isActive: rule?.isActive ?? true,
    });
    if (rule) {
      for (const level of rule.levels) this.levels.push(createLevelForm(level));
    } else {
      // Un premier niveau pret a remplir : une regle a zero niveau ne sert a rien.
      this.levels.push(createLevelForm({ name: 'Niveau 1', level: 1, delayMinutes: 10 }));
    }
    this.levelForms.set([...this.levels.controls]);
    this.levelValues.set(this.levels.getRawValue());
    this.zone.set(rule?.zone ?? null);
    this.targetsMachine.set(!!rule?.machineId);
  }
}
