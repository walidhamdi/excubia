import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la page Societes (surface plateforme,
 * SUPER_ADMIN), element par element dans l'ordre de lecture. Filtrees a
 * l'execution (voir `TourService.start`) : badges « Inactive » / « Pilotee »
 * absents, boutons sans `company:update` ou `company:rotate-enrollment-token`...
 * Les selecteurs de carte visent la PREMIERE societe affichee.
 */
export function buildCompaniesTourSteps(): DriveStep[] {
  return [
    // --- En-tete --------------------------------------------------------------
    {
      element: '[data-tour="companies-create"]',
      popover: {
        title: 'Créer un client',
        description:
          'Crée une société cliente et, dans le même geste, son premier administrateur (nom, e-mail, mot de passe). C\'est lui qui gérera ensuite le personnel de l\'usine.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="companies-search"]',
      popover: {
        title: 'Recherche',
        description: 'Filtre les sociétés à la frappe par nom ou identifiant, sans tenir compte des accents ni des majuscules.',
        side: 'bottom',
      },
    },

    // --- Carte societe --------------------------------------------------------
    {
      element: '[data-tour="company-card"]',
      popover: {
        title: 'Carte société',
        description:
          'Une carte par société cliente, par ordre alphabétique. La carte de la société actuellement pilotée est encadrée de la couleur principale.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-name"]',
      popover: {
        title: 'Nom et identifiant',
        description:
          'Le nom de la société, suivi de son identifiant court (en gris), fixé à la création et non modifiable.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-inactive"]',
      popover: {
        title: 'Société inactive',
        description: 'Société désactivée : aucun de ses comptes ne peut plus accéder à l\'application. Réactivez-la via « Modifier ».',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-piloted"]',
      popover: {
        title: 'Société pilotée',
        description: 'La société dont les données s\'affichent actuellement dans les autres écrans (machines, ordres, personnel…).',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-counts"]',
      popover: {
        title: 'Volumes',
        description: 'Nombre de machines, de zones et d\'utilisateurs rattachés à la société.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-token"]',
      popover: {
        title: 'Jeton d\'enrôlement',
        description:
          'Le jeton Jetson propre à la société, masqué par défaut. À ne communiquer qu\'aux personnes qui configurent les boîtiers.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-token-reveal"]',
      popover: {
        title: 'Afficher / masquer',
        description: 'Affiche le jeton en clair, ou le masque à nouveau. L\'affichage n\'est conservé que sur cette page.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-token-copy"]',
      popover: {
        title: 'Copier le jeton',
        description:
          'Copie le jeton dans le presse-papiers sans l\'afficher. Si le navigateur le refuse (site hors HTTPS), affichez-le et copiez-le à la main.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-token-rotate"]',
      popover: {
        title: 'Régénérer le jeton',
        description:
          'Remplace le jeton, après confirmation par votre mot de passe. L\'ancien cesse aussitôt de fonctionner : tout Jetson qui le détient doit être reconfiguré.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="company-edit"]',
      popover: {
        title: 'Modifier',
        description: 'Change le nom de la société ou l\'active / la désactive.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="company-pilot"]',
      popover: {
        title: 'Piloter cette société',
        description:
          'Sélectionne la société, comme le sélecteur de l\'en-tête : tous les écrans affichent alors ses données. Sur la société déjà pilotée, le bouton devient « Quitter cette société ».',
        side: 'left',
      },
    },
  ];
}
