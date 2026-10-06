import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import type { CompanyRef } from '@core/models/company-ref.model';
import type { DetectedJetson } from '@domain/jetsons/jetsons.model';

export interface AdoptJetsonForm {
  readonly label: string;
  readonly companyId: string | null;
}

/** Adoption d'un boitier detecte — le SEUL geste qui l'ecrit en base. Presentationnel. */
@Component({
  selector: 'app-adopt-jetson-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, SelectModule, MessageModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    label,
    .caption {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .device {
      padding: 0.75rem;
      margin-bottom: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
    }
    code {
      display: block;
      word-break: break-all;
      margin: 0.25rem 0;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      line-height: 1.5;
      margin: 0 0 1rem;
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <p-dialog
      [visible]="device() !== null"
      (visibleChange)="!$event && close.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '32rem' }"
      [breakpoints]="{ '575px': '95vw' }"
      header="Adopter le boîtier"
    >
      @if (device(); as target) {
        <div class="device">
          <div class="caption">Matricule présenté par l'appareil</div>
          <code>{{ target.matricule }}</code>
          <div class="caption">{{ target.ip ?? 'IP inconnue' }} · {{ target.online ? 'en ligne' : 'hors ligne' }}</div>
        </div>

        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="adoptLabel">Nom du boîtier</label>
            <input pInputText id="adoptLabel" formControlName="label" placeholder="Jetson atelier 3" />
          </div>
          @if (companies().length) {
            <div class="field">
              <label for="adoptCompany">Usine propriétaire</label>
              <p-select
                inputId="adoptCompany"
                formControlName="companyId"
                [options]="companyOptions()"
                optionLabel="name"
                optionValue="id"
                placeholder="Pool plateforme (allouer plus tard)"
                [showClear]="true"
                appendTo="body"
                styleClass="w-full"
              />
            </div>
          }
          <p class="hint">
            L'adoption crée l'enregistrement avec ce matricule : l'appareil sera reconnu au battement suivant,
            sans redémarrage. Vous pourrez ensuite l'allouer et le lier à une machine.
          </p>

          @if (failureMessage(); as message) {
            <p-message severity="error" [text]="message" styleClass="w-full" />
          }

          <div class="footer">
            <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
            <p-button type="submit" label="Adopter" [loading]="saving()" [disabled]="form.invalid || saving()" />
          </div>
        </form>
      }
    </p-dialog>
  `,
})
export class AdoptJetsonDialog {
  readonly device = input<DetectedJetson | null>(null);
  readonly companies = input<readonly CompanyRef[]>([]);
  readonly defaultCompanyId = input<string | null>(null);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<AdoptJetsonForm>();
  readonly close = output<void>();

  protected readonly companyOptions = computed(() => [...this.companies()]);

  protected readonly form = inject(FormBuilder).group({
    label: ['', Validators.maxLength(255)],
    companyId: [null as string | null],
  });

  constructor() {
    effect(() => {
      const device = this.device();
      const companyId = this.defaultCompanyId();
      if (device) untracked(() => this.form.reset({ label: device.label ?? '', companyId }));
    });
  }

  protected submit(): void {
    if (this.form.invalid) return;
    const { label, companyId } = this.form.getRawValue();
    this.submitted.emit({ label: label ?? '', companyId: companyId ?? null });
  }
}
