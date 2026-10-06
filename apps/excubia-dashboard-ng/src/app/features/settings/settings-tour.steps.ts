import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee des Reglages : la barre d'onglets, puis le
 * contenu de l'onglet par defaut (Escalade), element par element. Sur un autre
 * onglet, seules les etapes dont l'element est present restent (la barre
 * d'onglets). Filtrees a l'execution (voir `TourService.start`) : bandeau
 * « aucune societe », boutons de gestion sans `escalation:manage`, panneau de
 * couverture tout vert... Les etapes « regle » et « niveau » visent la
 * PREMIERE regle affichee et son premier niveau.
 *
 * Ordre d'application des regles : `rule-matching.ts` cote serveur ;
 * couverture : `escalation-coverage.service.ts`.
 */
export function buildSettingsTourSteps(): DriveStep[] {
  return [
    {
      element: '[data-tour="settings-tabs"]',
      popover: {
        title: 'Sections des réglages',
        description:
          'Escalade : qui est prévenu quand une machine tombe. Arrêts planifiés : maintenances prévues pendant lesquelles un arrêt ne déclenche pas d\'alerte. Rôles & permissions : ce que chaque rôle peut faire. Apprentissage : par machine, observer, faire valider puis activer les alertes. Seules les sections auxquelles vous avez droit apparaissent.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="settings-company-warning"]',
      popover: {
        title: 'Aucune société sélectionnée',
        description:
          'Vous voyez les réglages de toutes les sociétés à la fois. Pour en créer ou en modifier, choisissez d\'abord une société dans l\'en-tête.',
        side: 'bottom',
      },
    },

    // --- Couverture ------------------------------------------------------------
    {
      element: '[data-tour="escalation-coverage"]',
      popover: {
        title: 'Couverture d\'escalade',
        description:
          'Vérifie que chaque machine a sa propre règle active. Une machine sans politique ne préviendra personne en cas de panne et ne produira plus d\'étiquette pour l\'apprentissage du modèle. Une seule ligne verte quand tout est couvert.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="coverage-ok"]',
      popover: {
        title: 'Parc entièrement couvert',
        description:
          'Chaque machine a sa propre règle active : aucune ne dépend de la règle par défaut ni ne reste sans politique.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="coverage-badges"]',
      popover: {
        title: 'Résumé des problèmes',
        description:
          'Rouge : machines qui envoient des relevés mais n\'ont aucune règle, le cas urgent. Orange : machines sans règle mais silencieuses (aucun relevé), et machines qui ne tiennent que grâce à la règle par défaut.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="coverage-toggle"]',
      popover: {
        title: 'Toutes les machines',
        description:
          'Par défaut seules les machines à problème sont listées ; ce bouton affiche tout le parc, machines couvertes comprises, puis revient aux seuls problèmes.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="coverage-alert"]',
      popover: {
        title: 'Alerte de couverture',
        description:
          'Apparaît dès qu\'une machine qui émet des relevés n\'a aucune règle : en cas de panne, personne ne serait prévenu. À corriger en priorité en lui créant une règle.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="coverage-row"]',
      popover: {
        title: 'Ligne machine',
        description:
          'Machine, zone et société, nombre de relevés reçus (« silencieuse » s\'il n\'y en a aucun), puis le verdict : nom de sa règle (vert), « Règle par défaut seulement » (orange) ou « Aucune politique » (rouge).',
        side: 'bottom',
      },
    },

    // --- Regles ------------------------------------------------------------------
    {
      element: '[data-tour="escalation-intro"]',
      popover: {
        title: 'Principe de l\'escalade',
        description:
          'Quand un ordre de réparation s\'ouvre, le niveau 1 est alerté tout de suite. Sans prise en charge, chaque niveau est réalerté après son attente autant de fois que prévu, puis l\'escalade passe au niveau suivant.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="escalation-add"]',
      popover: {
        title: 'Ajouter une règle',
        description:
          'Crée une règle pour une machine précise, ou pour des critères (zone, marque, type, priorité), éventuellement comme règle par défaut. Désactivé tant qu\'aucune société n\'est sélectionnée.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="escalation-group"]',
      popover: {
        title: 'Groupes de règles',
        description:
          'Les règles sont rangées dans l\'ordre où le serveur les applique : machines ciblées d\'abord, puis par zone, puis les critères sans zone, et la règle par défaut en dernier recours. Une seule règle s\'applique : la plus précise.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="escalation-rule"]',
      popover: {
        title: 'Une règle',
        description:
          'Une carte par règle : son nom, à qui elle s\'applique, et son échelle de niveaux. Une règle inactive est grisée et n\'est jamais appliquée.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="rule-title"]',
      popover: {
        title: 'Nom et étiquettes',
        description:
          '« Par défaut » : utilisée quand aucune autre ne correspond. « Inactive » : ignorée. « Aucun niveau » (rouge) : elle ne prévient personne. Une priorité affichée limite la règle aux ordres de cette priorité.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="rule-criteria"]',
      popover: {
        title: 'Critères',
        description:
          'Ce qui rattache une machine à la règle : la machine nommée, ou sa zone, sa marque et son type. « Toutes zones » : aucune zone imposée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="rule-actions"]',
      popover: {
        title: 'Actions sur la règle',
        description:
          '« Niveau » ajoute un palier à l\'échelle, « Modifier » change le nom, les critères ou l\'état actif, la corbeille supprime la règle et ses niveaux après confirmation par mot de passe.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="rule-no-levels"]',
      popover: {
        title: 'Règle sans niveau',
        description:
          'Cette règle peut être choisie pour une machine mais ne préviendra personne : ajoutez-lui au moins un niveau.',
        side: 'bottom',
      },
    },

    // --- Niveaux -----------------------------------------------------------------
    {
      element: '[data-tour="level-rank"]',
      popover: {
        title: 'Rang du niveau',
        description:
          'N1, N2... : l\'ordre des paliers. Il passe en orange avec la mention « rang en double » quand deux niveaux de la règle portent le même numéro.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="level-delay"]',
      popover: {
        title: 'Attente de réponse',
        description:
          'Temps laissé à ce niveau après chaque alerte avant de réalerter ou de passer au suivant. « ×3 » : le niveau est alerté trois fois.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="level-recipients"]',
      popover: {
        title: 'Destinataires',
        description:
          'Les personnes prévenues à ce niveau (trois noms au plus, puis « +N »). En orange « personne » : le niveau ne prévient personne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="level-channels"]',
      popover: {
        title: 'Canaux',
        description:
          'Comment elles sont prévenues : Push, SMS, E-mail, Appel. « aucun canal » en orange : personne ne recevra rien.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="level-actions"]',
      popover: {
        title: 'Modifier ou supprimer le niveau',
        description:
          'Le crayon change délai, destinataires et canaux ; la croix supprime le niveau après confirmation par mot de passe.',
        side: 'left',
      },
    },
  ];
}
