import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { Company } from '@domain/companies/company.model';

/**
 * Cartes des societes — presentationnel.
 *
 * Le masquage du jeton d'enrolement est un etat purement visuel, local : il
 * ne survit pas a la navigation et ne concerne aucun autre ecran.
 */
@Component({
  selector: 'app-company-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule],
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    .card {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-lg);
      background: var(--p-content-background);
      min-width: 0;
    }
    .card--active {
      border-color: var(--p-primary-color);
    }
    .main {
      flex: 1 1 18rem;
      min-width: 0;
    }
    .title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .title h2 {
      font-size: 1rem;
      font-weight: 700;
      margin: 0;
      overflow-wrap: anywhere;
    }
    .counts {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-top: 0.375rem;
    }
    .token {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.5rem;
      margin-top: 0.625rem;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    code {
      font-size: 0.75rem;
      padding: 0.125rem 0.375rem;
      border-radius: var(--p-border-radius-sm);
      background: var(--p-content-hover-background);
      color: var(--p-text-color);
      word-break: break-all;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem;
      justify-content: flex-end;
    }
  `,
  template: `
    @for (company of companies(); track company.id) {
      <article class="card" data-tour="company-card" [class.card--active]="company.id === activeCompanyId()">
        <div class="main">
          <div class="title" data-tour="company-name">
            <h2>{{ company.name }}</h2>
            <p-tag [value]="company.slug" severity="secondary" />
            @if (!company.isActive) {
              <p-tag data-tour="company-inactive" value="Inactive" severity="danger" />
            }
            @if (company.id === activeCompanyId()) {
              <p-tag data-tour="company-piloted" value="Pilotée" severity="success" />
            }
          </div>
          <div class="counts" data-tour="company-counts">
            {{ company.counts.machines }} machine(s) · {{ company.counts.zones }} zone(s) ·
            {{ company.counts.users }} utilisateur(s)
          </div>
          <div class="token" data-tour="company-token">
            <span [id]="'token-label-' + company.id">Jeton d'enrôlement Jetson :</span>
            <code [attr.aria-labelledby]="'token-label-' + company.id">{{
              revealed().has(company.id) ? company.enrollmentToken : MASK
            }}</code>
            <p-button
              data-tour="company-token-reveal"
              [icon]="revealed().has(company.id) ? 'pi pi-eye-slash' : 'pi pi-eye'"
              severity="secondary"
              [text]="true"
              size="small"
              [ariaLabel]="(revealed().has(company.id) ? 'Masquer' : 'Afficher') + ' le jeton de ' + company.name"
              (onClick)="toggleReveal(company.id)"
            />
            <p-button
              data-tour="company-token-copy"
              icon="pi pi-copy"
              severity="secondary"
              [text]="true"
              size="small"
              [ariaLabel]="'Copier le jeton de ' + company.name"
              (onClick)="copy.emit(company)"
            />
            @if (canRotate()) {
              <p-button
                data-tour="company-token-rotate"
                icon="pi pi-refresh"
                severity="warn"
                [text]="true"
                size="small"
                [ariaLabel]="'Régénérer le jeton de ' + company.name"
                [disabled]="busy()"
                (onClick)="rotate.emit(company)"
              />
            }
          </div>
        </div>
        <div class="actions">
          @if (canUpdate()) {
            <p-button
              data-tour="company-edit"
              label="Modifier"
              icon="pi pi-pencil"
              severity="secondary"
              [outlined]="true"
              size="small"
              (onClick)="edit.emit(company)"
            />
          }
          <p-button
            data-tour="company-pilot"
            [label]="company.id === activeCompanyId() ? 'Quitter cette société' : 'Piloter cette société'"
            [severity]="company.id === activeCompanyId() ? 'warn' : 'primary'"
            [outlined]="true"
            size="small"
            (onClick)="piloted.emit(company.id === activeCompanyId() ? null : company.id)"
          />
        </div>
      </article>
    }
  `,
})
export class CompanyList {
  readonly companies = input.required<readonly Company[]>();
  readonly activeCompanyId = input<string | null>(null);
  readonly canUpdate = input(false);
  readonly canRotate = input(false);
  readonly busy = input(false);

  readonly piloted = output<string | null>();
  readonly edit = output<Company>();
  readonly rotate = output<Company>();
  readonly copy = output<Company>();

  protected readonly MASK = '••••••••-••••-••••-••••-••••••••••••';

  protected readonly revealed = signal<ReadonlySet<string>>(new Set());

  /** Revele le jeton (apres une rotation, pour qu'il soit lisible sans clic de plus). */
  reveal(id: string): void {
    this.revealed.update((current) => new Set(current).add(id));
  }

  protected toggleReveal(id: string): void {
    this.revealed.update((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
}
