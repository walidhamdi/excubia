import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface NavigationItem {
  readonly label: string;
  readonly icon: string;
  readonly path: string;
}

/**
 * Navigation laterale — presentationnel.
 *
 * Il ne DECIDE pas quels liens afficher : il affiche ceux qu'on lui donne. Le
 * filtrage par capacite appartient au conteneur, ce qui evite de dupliquer la
 * regle d'autorisation dans un composant de presentation.
 */
@Component({
  selector: 'app-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  styles: `
    :host {
      display: block;
      width: var(--app-shell-sidebar-width);
      flex: 0 0 auto;
      border-right: 1px solid var(--p-content-border-color);
      background: var(--p-content-background);
    }
    .brand {
      padding: 1.25rem 1rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .brand__name {
      font-weight: 700;
      letter-spacing: 0.18em;
      color: var(--p-primary-color);
    }
    .brand__tagline {
      font-size: 0.625rem;
      letter-spacing: 0.14em;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    nav {
      padding: 0.75rem 0.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }
    a {
      display: flex;
      align-items: center;
      gap: 0.625rem;
      padding: 0.625rem 0.75rem;
      border-radius: var(--p-border-radius-md);
      color: var(--p-text-muted-color);
      text-decoration: none;
      font-size: 0.875rem;
      transition: background-color 0.15s, color 0.15s;
    }
    a:hover {
      background: var(--p-content-hover-background);
      color: var(--p-text-color);
    }
    a.is-active {
      background: var(--p-highlight-background);
      color: var(--p-highlight-color);
      font-weight: 600;
    }
  `,
  template: `
    <div class="brand">
      <div class="brand__name">EXCUBIA</div>
      <div class="brand__tagline">FACTORY AI SUPERVISOR</div>
    </div>
    <nav>
      @for (item of items(); track item.path) {
        <a [routerLink]="item.path" routerLinkActive="is-active">
          <i [class]="item.icon"></i>
          <span>{{ item.label }}</span>
        </a>
      }
    </nav>
  `,
})
export class Sidebar {
  readonly items = input.required<readonly NavigationItem[]>();
}
