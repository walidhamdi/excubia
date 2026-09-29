import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ZonesFacade } from '../../facades/zones.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { ZoneEditorDialog } from '../../components/zone-editor-dialog/zone-editor-dialog';
import type { Zone } from '@core/zones/zone.model';

/**
 * CRUD des zones — composant CONTENEUR.
 *
 * Un SUPER_ADMIN doit avoir designe une societe avant de creer : il n'en
 * possede aucune, et le serveur refuserait la creation en 400. On desactive
 * donc l'action plutot que de laisser partir une requete vouee a echouer.
 */
@Component({
  selector: 'app-zones-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TableModule, TagModule, MessageModule, ConfirmDialogModule, ZoneEditorDialog],
  providers: [ZonesFacade, ConfirmationService],
  styles: `
    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.25rem;
    }
    h1 {
      font-size: 1.25rem;
      font-weight: 700;
      margin: 0;
    }
    .subtitle {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    .actions {
      display: flex;
      gap: 0.375rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <header class="page-header">
      <div>
        <h1>Zones</h1>
        <div class="subtitle">{{ facade.zones().length }} zone(s)</div>
      </div>
      <p-button
        label="Ajouter une zone"
        icon="pi pi-plus"
        [disabled]="!canCreate() || tenant.requiresCompanySelection()"
        (onClick)="openCreate()"
      />
    </header>

    @if (tenant.requiresCompanySelection()) {
      <p-message
        severity="warn"
        text="Selectionnez une societe dans l'en-tete pour pouvoir creer une zone."
        styleClass="w-full"
      />
    }

    <p-table [value]="rows()" [loading]="facade.loading()" dataKey="id" styleClass="p-datatable-sm">
      <ng-template #header>
        <tr>
          <th>Zone</th>
          <th>Machines</th>
          <th style="width: 12rem"></th>
        </tr>
      </ng-template>
      <ng-template #body let-zone>
        <tr>
          <td>
            {{ zone.name }}
            @if (zone.companyName) {
              <p-tag [value]="zone.companyName" severity="secondary" />
            }
          </td>
          <td>{{ zone.machineCount }}</td>
          <td>
            <div class="actions">
              @if (canRename()) {
                <p-button
                  label="Renommer"
                  severity="secondary"
                  [outlined]="true"
                  size="small"
                  (onClick)="openRename(zone)"
                />
              }
              @if (canDelete()) {
                <p-button
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  size="small"
                  (onClick)="confirmDelete(zone)"
                />
              }
            </div>
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="3" style="text-align: center; padding: 2rem">Aucune zone.</td>
        </tr>
      </ng-template>
    </p-table>

    <app-zone-editor-dialog
      [visible]="editorOpen()"
      [zone]="editedZone()"
      [saving]="facade.saving()"
      [failureMessage]="facade.failure()?.message ?? null"
      (submitted)="save($event)"
      (close)="closeEditor()"
    />

    <p-confirmDialog />
  `,
})
export class ZonesPage {
  protected readonly facade = inject(ZonesFacade);
  protected readonly tenant = inject(TenantFacade);
  private readonly confirmation = inject(ConfirmationService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('zone:create');
  protected readonly canRename = this.permissions.can('zone:update');
  protected readonly canDelete = this.permissions.can('zone:delete');

  protected readonly editorOpen = signal(false);
  protected readonly editedZone = signal<Zone | null>(null);

  /** p-table attend un tableau mutable ; copie a la frontiere. */
  protected readonly rows = () => [...this.facade.zones()];

  constructor() {
    this.facade.load();
  }

  protected openCreate(): void {
    this.editedZone.set(null);
    this.editorOpen.set(true);
  }

  protected openRename(zone: Zone): void {
    this.editedZone.set(zone);
    this.editorOpen.set(true);
  }

  protected closeEditor(): void {
    this.editorOpen.set(false);
  }

  protected save(name: string): void {
    const zone = this.editedZone();
    if (zone) this.facade.rename({ id: zone.id, name });
    else this.facade.create({ name, companyId: this.tenant.targetCompanyId() });
    this.closeEditor();
  }

  protected confirmDelete(zone: Zone): void {
    this.confirmation.confirm({
      header: 'Supprimer la zone',
      message: `La zone "${zone.name}" sera supprimee definitivement.`,
      acceptLabel: 'Supprimer',
      rejectLabel: 'Annuler',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.facade.remove(zone.id),
    });
  }
}
