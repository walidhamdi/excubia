import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import type { CreateMachineCommand, Machine } from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';

/**
 * Declaration d'une machine — presentationnel.
 *
 * Le matricule n'est PAS saisi : le serveur le genere et le renvoie. Apres
 * succes, le dialogue le presente au lieu de se refermer, car c'est cette
 * chaine qu'il faut reporter sur le Jetson — et le flux de creation est la
 * seule occasion naturelle de la lire.
 */
@Component({
  selector: 'app-create-machine-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    MessageModule,
  ],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    @media (max-width: 480px) {
      .grid-2 {
        grid-template-columns: 1fr;
      }
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 1rem;
    }
    .matricule-box {
      padding: 0.875rem;
      border: 1px solid var(--p-primary-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-hover-background);
      margin: 1rem 0;
      word-break: break-all;
    }
    .matricule-box__label {
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.375rem;
    }
    .matricule-box__value {
      font-family: ui-monospace, monospace;
      font-size: 0.9375rem;
      color: var(--p-primary-color);
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '30rem' }"
      [breakpoints]="{ '575px': '95vw' }"
      [header]="created() ? 'Machine créée' : 'Créer une machine'"
    >
      @if (created(); as machine) {
        <p>
          <strong>{{ machine.name }}</strong> a été créée. Elle ne recevra de mesures qu'une fois un
          boîtier branché dessus, depuis la flotte de boîtiers.
        </p>
        <div class="matricule-box">
          <div class="matricule-box__label">MATRICULE DE LA MACHINE</div>
          <div class="matricule-box__value">{{ machine.matricule }}</div>
        </div>
        <div class="footer">
          <p-button
            label="Copier le matricule"
            icon="pi pi-copy"
            severity="secondary"
            [outlined]="true"
            (onClick)="copyMatricule(machine)"
          />
          <p-button label="Terminé" (onClick)="close.emit()" />
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="machineName">Nom de la machine</label>
            <input
              pInputText
              id="machineName"
              formControlName="name"
              placeholder="KOMAX Kappa 320 - L3"
            />
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="machineType">Type</label>
              <input pInputText id="machineType" formControlName="type" placeholder="Cut & Strip" />
            </div>
            <div class="field">
              <label for="machineBrand">Marque</label>
              <input pInputText id="machineBrand" formControlName="brand" placeholder="KOMAX" />
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="machineZone">Zone (optionnel)</label>
              <p-select
                inputId="machineZone"
                formControlName="zoneId"
                [options]="zoneOptions()"
                optionLabel="name"
                optionValue="id"
                placeholder="Non assignée"
                [showClear]="true"
                appendTo="body"
              />
            </div>
            <div class="field">
              <label for="machineLine">Ligne (optionnel)</label>
              <input pInputText id="machineLine" formControlName="line" placeholder="Ligne 3" />
            </div>
          </div>

          <div class="hint">
            Seules les zones de la société concernée sont proposées — le serveur refuse toute autre
            zone. Le matricule est généré par le serveur et affiché après création.
          </div>

          @if (failureMessage(); as message) {
            <p-message severity="error" [text]="message" styleClass="w-full" />
          }

          <div class="footer">
            <p-button
              label="Annuler"
              severity="secondary"
              [outlined]="true"
              (onClick)="close.emit()"
            />
            <p-button
              type="submit"
              label="Créer"
              [loading]="saving()"
              [disabled]="form.invalid || saving()"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
})
export class CreateMachineDialog {
  readonly visible = input.required<boolean>();
  readonly zones = input.required<readonly Zone[]>();
  readonly saving = input<boolean>(false);
  readonly created = input<Machine | null>(null);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<Omit<CreateMachineCommand, 'companyId'>>();
  readonly close = output<void>();

  protected readonly zoneOptions = computed(() => [...this.zones()]);

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    type: [''],
    brand: [''],
    line: [''],
    zoneId: [null as string | null],
  });

  constructor() {
    // Creation acceptee : le formulaire repart vierge pour la suivante.
    effect(() => {
      if (this.created()) untracked(() => this.form.reset());
    });
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected copyMatricule(machine: Machine): void {
    void navigator.clipboard?.writeText(machine.matricule);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({
      name: value.name.trim(),
      type: value.type.trim(),
      brand: value.brand.trim(),
      line: value.line.trim() || null,
      zoneId: value.zoneId,
    });
  }
}
