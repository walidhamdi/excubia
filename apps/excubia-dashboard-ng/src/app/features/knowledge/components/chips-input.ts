import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { ChipModule } from 'primeng/chip';
import { InputTextModule } from 'primeng/inputtext';

/**
 * Saisie d'une liste de textes (symptomes, causes, pieces…) : Entree ajoute,
 * la croix retire. Remplace les « valeurs separees par des virgules » du
 * dashboard React, qui coupaient toute phrase contenant une virgule.
 *
 * Controle de formulaire (`formControlName`) : la valeur est `string[]`.
 */
@Component({
  selector: 'app-chips-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChipModule, InputTextModule],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ChipsInput), multi: true }],
  styles: `
    :host {
      display: block;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-bottom: 0.375rem;
    }
    .chips:empty {
      display: none;
    }
    input {
      width: 100%;
    }
  `,
  template: `
    <div class="chips">
      @for (item of items(); track $index) {
        <p-chip [label]="item" [removable]="!disabled()" (onRemove)="removeAt($index)" />
      }
    </div>
    <input
      pInputText
      [id]="inputId()"
      [placeholder]="placeholder()"
      [disabled]="disabled()"
      [attr.aria-describedby]="inputId() + '-hint'"
      (keydown.enter)="add($event)"
      (blur)="add($event)"
    />
    <span class="p-hidden-accessible" [id]="inputId() + '-hint'">Entrée pour ajouter l'élément.</span>
  `,
})
export class ChipsInput implements ControlValueAccessor {
  readonly inputId = input.required<string>();
  readonly placeholder = input('Saisir puis Entrée');

  protected readonly items = signal<readonly string[]>([]);
  protected readonly disabled = signal(false);

  private onChange: (value: string[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: readonly string[] | null): void {
    this.items.set(value ?? []);
  }

  registerOnChange(fn: (value: string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  protected add(event: Event): void {
    const field = event.target as HTMLInputElement;
    const value = field.value.trim();
    if (event.type === 'keydown') event.preventDefault(); // Entree ne doit pas soumettre le formulaire
    if (event.type === 'blur') this.onTouched();
    if (!value) return;
    // Un doublon n'apporte rien : on l'ignore silencieusement.
    if (!this.items().includes(value)) this.commit([...this.items(), value]);
    field.value = '';
  }

  protected removeAt(index: number): void {
    this.commit(this.items().filter((_, i) => i !== index));
  }

  private commit(items: string[]): void {
    this.items.set(items);
    this.onChange(items);
  }
}
