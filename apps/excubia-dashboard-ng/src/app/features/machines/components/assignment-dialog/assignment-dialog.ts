import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import type { Machine } from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';
import type { StaffMember } from '@domain/staff/staff-member.model';

/**
 * Affectation zone et techniciens — presentationnel.
 *
 * Les listes proposees sont filtrees sur la societe DE LA MACHINE, pas sur
 * celle de l'utilisateur : un SUPER_ADMIN pilotant une usine ne doit pas
 * pouvoir y placer la zone d'une autre. Le serveur refuse de toute facon en
 * 400 ; le filtrage evite d'exposer un choix invalide.
 */
@Component({
  selector: 'app-assignment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DialogModule, ButtonModule, SelectModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.5rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 1.25rem;
    }
    .section-title {
      font-size: 0.8125rem;
      font-weight: 700;
      color: var(--p-primary-color);
      margin-bottom: 0.625rem;
    }
    .technician-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.5rem 0.75rem;
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-hover-background);
      margin-bottom: 0.375rem;
    }
    .technician-row__email {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-left: 0.5rem;
    }
    .empty {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-bottom: 1rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="machine() !== null"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '34rem' }"
      [header]="machine()?.name ?? ''"
    >
      @if (machine(); as target) {
        <div class="field">
          <label for="assignedZone">Zone</label>
          <p-select
            inputId="assignedZone"
            [options]="zoneOptions()"
            [ngModel]="target.zone?.id ?? null"
            (ngModelChange)="zoneSelected.emit($event)"
            optionLabel="name"
            optionValue="id"
            placeholder="Non assignee"
            [showClear]="true"
            appendTo="body"
          />
        </div>
        <div class="hint">Seules les zones de la societe de cette machine sont proposees.</div>

        <div class="section-title">Techniciens</div>
        @if (technicianOptions().length === 0) {
          <div class="empty">
            Aucun technicien dans cette societe — creez-en un depuis la page Personnel.
          </div>
        }
        @for (technician of technicianOptions(); track technician.id) {
          <div class="technician-row">
            <div>
              <span>{{ technician.name }}</span>
              <span class="technician-row__email">{{ technician.email }}</span>
            </div>
            @if (isAssigned(target, technician.id)) {
              <p-button
                label="Retirer"
                severity="danger"
                [text]="true"
                size="small"
                (onClick)="technicianUnassigned.emit(technician.id)"
              />
            } @else {
              <p-button
                label="Assigner"
                severity="secondary"
                [outlined]="true"
                size="small"
                (onClick)="technicianAssigned.emit(technician.id)"
              />
            }
          </div>
        }
      }
    </p-dialog>
  `,
})
export class AssignmentDialog {
  readonly machine = input.required<Machine | null>();
  readonly zones = input.required<readonly Zone[]>();
  readonly technicians = input.required<readonly StaffMember[]>();

  readonly zoneSelected = output<string | null>();
  readonly technicianAssigned = output<string>();
  readonly technicianUnassigned = output<string>();
  readonly close = output<void>();

  protected readonly zoneOptions = computed(() => {
    const companyId = this.machine()?.companyId;
    return this.zones().filter((zone) => !companyId || zone.companyId === companyId);
  });

  protected readonly technicianOptions = computed(() => {
    const companyId = this.machine()?.companyId;
    return this.technicians().filter(
      (technician) => !companyId || technician.companyId === null || technician.companyId === companyId,
    );
  });

  protected isAssigned(machine: Machine, technicianId: string): boolean {
    return machine.technicians.some((technician) => technician.id === technicianId);
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }
}
