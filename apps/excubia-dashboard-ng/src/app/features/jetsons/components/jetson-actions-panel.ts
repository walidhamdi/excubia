import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { JETSON_COMMANDS, type JetsonCommand, type JetsonCommandResult } from '@domain/jetsons/jetsons.model';
import { JETSON_COMMAND_LABELS } from '../jetson-labels';

/**
 * Commandes device — presentationnel.
 *
 * Le serveur les accepte mais ne les transmet a personne (aucun canal sortant,
 * `delivered: false`). On le dit AVANT le clic et on affiche sa reponse telle
 * quelle apres : rien n'est simule.
 */
@Component({
  selector: 'app-jetson-actions-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, MessageModule],
  styles: `
    p-message {
      display: block;
      margin-bottom: 0.875rem;
    }
    .buttons {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-bottom: 0.875rem;
    }
  `,
  template: `
    <p-message
      severity="warn"
      text="Canal de commande non implémenté : le serveur ne publie aucun message vers les boîtiers. Chaque bouton appelle bien le serveur, qui répond explicitement que la commande n'a été transmise à personne."
    />
    <div class="buttons">
      @for (command of commands; track command) {
        <p-button
          [label]="labels[command]!.label"
          [icon]="labels[command]!.icon"
          severity="secondary"
          [outlined]="true"
          size="small"
          [disabled]="!canCommand() || busy()"
          (onClick)="send.emit(command)"
        />
      }
    </div>
    @if (result(); as answer) {
      <p-message
        [severity]="answer.delivered ? 'success' : 'info'"
        [text]="answer.delivered ? 'Commande « ' + answer.command + ' » transmise.' : (answer.detail ?? 'Commande non transmise.')"
      />
    }
  `,
})
export class JetsonActionsPanel {
  readonly canCommand = input(false);
  readonly busy = input(false);
  readonly result = input<JetsonCommandResult | null>(null);

  readonly send = output<JetsonCommand>();

  protected readonly commands = JETSON_COMMANDS;
  protected readonly labels = JETSON_COMMAND_LABELS;
}
