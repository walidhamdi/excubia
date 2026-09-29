import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { ErrorState, LoadingState } from '@shared/ui/state-views';
import { formatDuration } from '@shared/pipes/duration.pipe';
import type { KnowledgeDraft } from '@domain/knowledge/knowledge.model';
import { KnowledgeDetailStore } from '../../knowledge-detail.store';
import { KnowledgeSolutionsPanel } from '../../components/knowledge-solutions-panel';
import { KnowledgeInterventionsPanel } from '../../components/knowledge-interventions-panel';
import { KnowledgeEditorDialog } from '../../components/knowledge-editor-dialog';

/** Detail d'une fiche — `/knowledge/:id`, conteneur. */
@Component({
  selector: 'app-knowledge-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonModule,
    TagModule,
    PageHeader,
    StatCard,
    ErrorState,
    LoadingState,
    KnowledgeSolutionsPanel,
    KnowledgeInterventionsPanel,
    KnowledgeEditorDialog,
  ],
  providers: [KnowledgeDetailStore],
  styles: `
    .back {
      margin-bottom: 0.5rem;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: 1rem;
      margin-bottom: 1rem;
    }
    section {
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      min-width: 0;
    }
    h2 {
      font-size: 0.8125rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.5rem;
    }
    ul {
      margin: 0;
      padding-left: 1.125rem;
      font-size: 0.875rem;
      line-height: 1.6;
    }
    .muted {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .chips {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
    }
  `,
  template: `
    <div class="back">
      <p-button label="Base de connaissances" icon="pi pi-arrow-left" [text]="true" size="small" severity="secondary" routerLink="/knowledge" />
    </div>

    @if (store.loadFailure(); as failure) {
      <app-error-state [message]="failure.message" (retry)="store.load(id())" />
    } @else if (store.entry(); as entry) {
      <app-page-header [title]="'#' + entry.errorCode + ' — ' + entry.title" [subtitle]="validation()">
        @if (canValidate()) {
          <p-button
            [label]="entry.validatedBy ? 'Revalider' : 'Valider'"
            icon="pi pi-verified"
            severity="success"
            [outlined]="true"
            [disabled]="store.saving() || !userName()"
            (onClick)="validate()"
          />
        }
        @if (canUpdate()) {
          <p-button label="Modifier" icon="pi pi-pencil" severity="secondary" [outlined]="true" (onClick)="openEditor()" />
        }
        @if (canDelete()) {
          <p-button icon="pi pi-trash" severity="danger" [text]="true" ariaLabel="Supprimer la fiche" [disabled]="store.saving()" (onClick)="confirmDelete()" />
        }
      </app-page-header>

      <div class="stats">
        <app-stat-card label="Occurrences" [value]="entry.occurrences" tone="warn" />
        <app-stat-card label="Interventions" [value]="store.interventions()?.total ?? '—'" />
        <app-stat-card label="Temps moyen" [value]="repairTime()" />
        <app-stat-card label="Machine" [value]="entry.brand ?? '—'" [hint]="entry.machineType" />
      </div>

      <div class="grid">
        <section>
          <h2>Symptômes</h2>
          @if (entry.symptoms.length) {
            <ul>
              @for (symptom of entry.symptoms; track $index) {
                <li>{{ symptom }}</li>
              }
            </ul>
          } @else {
            <span class="muted">Non renseignés.</span>
          }
        </section>
        <section>
          <h2>Causes</h2>
          @if (entry.causes.length) {
            <ul>
              @for (cause of entry.causes; track $index) {
                <li>{{ cause }}</li>
              }
            </ul>
          } @else {
            <span class="muted">Non renseignées.</span>
          }
        </section>
        <section>
          <h2>Pièces nécessaires</h2>
          @if (entry.partsNeeded.length) {
            <div class="chips">
              @for (part of entry.partsNeeded; track $index) {
                <p-tag [value]="part" severity="secondary" />
              }
            </div>
          } @else {
            <span class="muted">Aucune.</span>
          }
        </section>
      </div>

      <div class="grid">
        <section>
          <h2>Solutions ({{ entry.solutions.length }})</h2>
          <app-knowledge-solutions-panel
            [solutions]="entry.solutions"
            [canEdit]="canUpdate()"
            [saving]="store.saving()"
            (add)="store.addSolution($event)"
            (remove)="confirmRemoveSolution($event)"
          />
        </section>
        <section>
          @if (store.interventionsFailure(); as failure) {
            <app-error-state [message]="failure.message" (retry)="store.loadInterventions(entry.id)" />
          } @else if (store.interventions(); as interventions) {
            <app-knowledge-interventions-panel [data]="interventions" />
          } @else {
            <app-loading-state [rows]="3" />
          }
        </section>
      </div>

      <app-knowledge-editor-dialog
        [visible]="editorOpen()"
        [entry]="entry"
        [saving]="store.saving()"
        [failureMessage]="store.failure()?.message ?? null"
        (submitted)="save($event)"
        (close)="editorOpen.set(false)"
      />
    } @else {
      <app-loading-state [rows]="6" />
    }
  `,
})
export class KnowledgeDetailPage {
  /** Parametre de route `:id`, lie par `withComponentInputBinding`. */
  readonly id = input.required<string>();

  protected readonly store = inject(KnowledgeDetailStore);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  private readonly router = inject(Router);
  private readonly datePipe = new DatePipe('fr-FR');
  private readonly auth = inject(AuthFacade);
  protected readonly userName = computed(() => this.auth.user()?.name ?? null);

  private readonly permissions = inject(PermissionService);
  protected readonly canUpdate = this.permissions.can('knowledge:update');
  protected readonly canDelete = this.permissions.can('knowledge:delete');
  protected readonly canValidate = this.permissions.can('knowledge:validate');

  protected readonly editorOpen = signal(false);

  protected readonly repairTime = computed(() => {
    const minutes = this.store.entry()?.avgRepairTime;
    return minutes === null || minutes === undefined ? '—' : formatDuration(minutes * 60);
  });

  protected readonly validation = computed(() => {
    const entry = this.store.entry();
    if (!entry?.validatedBy) return 'Fiche non validée';
    const when = entry.lastValidatedAt ? ` le ${this.datePipe.transform(entry.lastValidatedAt, 'short')}` : '';
    return `Validée par ${entry.validatedBy}${when}`;
  });

  constructor() {
    this.store.load(this.id);
  }

  protected openEditor(): void {
    this.store.clearFailure();
    this.editorOpen.set(true);
  }

  protected async save(draft: KnowledgeDraft): Promise<void> {
    if (await this.store.update(draft)) this.editorOpen.set(false);
  }

  /** Le serveur enregistre un NOM (colonne texte) : celui de l'utilisateur connecte. */
  protected async validate(): Promise<void> {
    const name = this.userName();
    if (name) await this.store.validate(name);
  }

  protected async confirmRemoveSolution(index: number): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Retirer la solution',
      message: "Cette solution sera retirée de la fiche. L'historique des interventions reste intact.",
      confirmLabel: 'Retirer',
    });
    if (confirmed) await this.store.removeSolution(index);
  }

  protected async confirmDelete(): Promise<void> {
    const entry = this.store.entry();
    if (!entry) return;
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer la fiche',
      message: `La fiche « #${entry.errorCode} — ${entry.title} » sera définitivement supprimée. Les ordres de réparation associés restent intacts.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed && (await this.store.remove())) await this.router.navigate(['/knowledge']);
  }
}
