import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { MessageModule } from 'primeng/message';
import { ROLE_LABELS, STAFF_ROLES, type Role } from '@core/models/role.model';
import type { CreateStaffMemberCommand } from '@domain/staff/staff-member.model';

const MIN_PASSWORD_LENGTH = 8;

/**
 * Creation d'un membre du personnel — presentationnel.
 *
 * Les roles proposes se limitent a `STAFF_ROLES` : la creation d'un
 * CLIENT_ADMIN passe par la creation de societe, et le serveur la refuse en
 * 403 depuis cet ecran. Ne pas la proposer evite une impasse a l'utilisateur —
 * ce n'est pas ce qui la rend impossible.
 */
@Component({
  selector: 'app-create-staff-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    PasswordModule,
    SelectModule,
    MultiSelectModule,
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
      [style]="{ width: '32rem' }"
      header="Ajouter un membre du personnel"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="staffName">Nom</label>
          <input pInputText id="staffName" formControlName="name" placeholder="Ahmed" />
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="staffEmail">Email</label>
            <input pInputText id="staffEmail" type="email" formControlName="email" />
          </div>
          <div class="field">
            <label for="staffPhone">Telephone</label>
            <input pInputText id="staffPhone" formControlName="phone" placeholder="+216 XX XXX XXX" />
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="staffRole">Role</label>
            <p-select
              inputId="staffRole"
              formControlName="role"
              [options]="roleOptions"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
            />
          </div>
          <div class="field">
            <label for="staffZones">Zone(s)</label>
            <p-multiSelect
              inputId="staffZones"
              formControlName="zoneLabels"
              [options]="zoneOptions()"
              display="chip"
              appendTo="body"
              placeholder="Choisir"
            />
          </div>
        </div>

        <div class="field">
          <label for="staffSkills">Competences (separees par des virgules)</label>
          <input
            pInputText
            id="staffSkills"
            formControlName="skills"
            placeholder="electrique, mecanique, sertissage"
          />
        </div>

        <div class="field">
          <label for="staffPassword">Mot de passe ({{ MIN_PASSWORD_LENGTH }} caracteres minimum)</label>
          <p-password
            inputId="staffPassword"
            formControlName="password"
            [feedback]="false"
            [toggleMask]="true"
            [inputStyle]="{ width: '100%' }"
          />
        </div>

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" styleClass="w-full" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            label="Creer"
            [loading]="saving()"
            [disabled]="form.invalid || saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class CreateStaffDialog {
  readonly visible = input.required<boolean>();
  readonly availableZoneLabels = input.required<readonly string[]>();
  readonly saving = input<boolean>(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<Omit<CreateStaffMemberCommand, 'companyId'>>();
  readonly close = output<void>();

  protected readonly MIN_PASSWORD_LENGTH = MIN_PASSWORD_LENGTH;
  protected readonly roleOptions = STAFF_ROLES.map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
  }));
  protected readonly zoneOptions = computed(() => [...this.availableZoneLabels()]);

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required]],
    email: ['', [Validators.required, Validators.email]],
    phone: [''],
    role: ['TECHNICIAN' as Role, [Validators.required]],
    zoneLabels: [[] as string[]],
    skills: [''],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
  });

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
      name: value.name.trim(),
      email: value.email.trim(),
      password: value.password,
      role: value.role,
      phone: value.phone.trim() || null,
      zoneLabels: value.zoneLabels,
      skills: value.skills
        .split(',')
        .map((skill) => skill.trim())
        .filter((skill) => skill.length > 0),
    });
  }
}
