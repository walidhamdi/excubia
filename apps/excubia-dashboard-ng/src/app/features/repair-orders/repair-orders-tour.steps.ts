import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la liste des ordres de reparation, element par
 * element, dans l'ordre de lecture. Filtrees a l'execution (voir
 * `TourService.start`) selon ce qui est present : les etapes de la vue
 * « Par machine » et celles de la vue « Liste » coexistent, seule la vue
 * affichee est visitee ; le bouton CSV n'existe qu'en vue Liste. Les etapes
 * de colonnes visent la PREMIERE ligne du tableau.
 *
 * Le tri et les agregats de la vue groupee suivent le calcul serveur
 * (`grouped-orders.query.ts`) : les modifier ensemble.
 */
export function buildRepairOrdersTourSteps(): DriveStep[] {
  return [
    // --- En-tete ------------------------------------------------------------
    {
      element: '[data-tour="ro-view"]',
      popover: {
        title: 'Mode d\'affichage',
        description:
          '« Par machine » regroupe les ordres sur une ligne par machine ; « Liste » affiche chaque ordre sur sa propre ligne, triable et exportable.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-export"]',
      popover: {
        title: 'Export CSV',
        description:
          'Télécharge les ordres affichés (avec les filtres en cours) dans un fichier tableur : machine, zone, code, description, priorité, statut, technicien et dates.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-refresh"]',
      popover: {
        title: 'Actualiser',
        description:
          'Recharge la liste immédiatement. Elle se met aussi à jour toute seule toutes les 30 secondes, au retour sur l\'onglet et à chaque nouvel ordre créé.',
        side: 'left',
      },
    },

    // --- Filtres ------------------------------------------------------------
    {
      element: '[data-tour="ro-search"]',
      popover: {
        title: 'Recherche',
        description:
          'Cherche dans le nom de la machine, la zone, la description du problème et le code erreur. Les filtres restent dans l\'adresse de la page : vous pouvez partager le lien.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-status"]',
      popover: {
        title: 'Filtre par statut',
        description:
          'Ouvert (personne ne l\'a pris), Affecté, En cours, Résolu (réparation déclarée), Vérifié (confirmé par les capteurs), Clôturé, Rouvert. Sans filtre, tous les statuts sont comptés, y compris les ordres clôturés.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-priority"]',
      popover: {
        title: 'Filtre par priorité',
        description: 'Ne garde que les ordres d\'une priorité donnée : Basse, Moyenne, Haute ou Critique.',
        side: 'bottom',
      },
    },

    // --- Vue « Par machine » ------------------------------------------------
    {
      element: '[data-tour="ro-grouped"]',
      popover: {
        title: 'Ordres par machine',
        description:
          'Une ligne par machine ayant des ordres correspondant aux filtres, la plus urgente en haut (priorité la plus haute, puis ordre le plus récent). Le total d\'ordres et de machines est rappelé sous le titre.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ro-row-expand"]',
      popover: {
        title: 'Déplier',
        description:
          'Affiche, sous la ligne, chaque ordre de la machine : statut, priorité, problème, technicien et date. Cliquez sur un problème pour ouvrir le détail de l\'ordre.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="ro-row-machine"]',
      popover: {
        title: 'Machine',
        description: 'Nom de la machine et, en dessous, sa zone.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-row-count"]',
      popover: {
        title: 'Ordres',
        description:
          'Nombre d\'ordres de cette machine qui correspondent aux filtres, tous statuts confondus si aucun statut n\'est choisi.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-row-priority"]',
      popover: {
        title: 'Priorité max.',
        description:
          'La priorité la plus haute parmi ces ordres : Critique en rouge, Haute en orange, Moyenne en bleu, Basse en gris.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-row-latest"]',
      popover: {
        title: 'Dernier problème',
        description:
          'Code erreur (précédé de #) et début de la description de l\'ordre le plus récent de la machine, parmi ceux qui correspondent aux filtres.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-row-date"]',
      popover: {
        title: 'Dernier ordre',
        description: 'Date et heure de création de cet ordre le plus récent.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="ro-paginator"]',
      popover: {
        title: 'Pagination',
        description: 'Passe d\'une page de machines à l\'autre et choisit combien en afficher par page (10, 25 ou 50).',
        side: 'top',
      },
    },

    // --- Vue « Liste » ------------------------------------------------------
    {
      element: '[data-tour="ro-flat"]',
      popover: {
        title: 'Liste des ordres',
        description:
          'Nombre d\'ordres affichés avec les filtres en cours. Dessous, un ordre par ligne, du plus récent au plus ancien : cliquez sur un en-tête de colonne pour trier (la priorité se trie par gravité).',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-machine"]',
      popover: {
        title: 'Machine',
        description: 'Machine concernée et sa zone. Cliquez sur le nom pour ouvrir le détail de l\'ordre.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-problem"]',
      popover: {
        title: 'Problème',
        description: 'Code erreur (précédé de #) et description de la panne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-priority"]',
      popover: {
        title: 'Priorité',
        description: 'Critique en rouge, Haute en orange, Moyenne en bleu, Basse en gris.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-status"]',
      popover: {
        title: 'Statut',
        description:
          'Où en est l\'ordre. En rouge, Ouvert ou Rouvert : personne ne s\'en occupe, ou les capteurs montrent la machine toujours en panne. Orange : Affecté ; bleu : En cours ; vert : Résolu ou Vérifié ; gris : Clôturé.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-assignee"]',
      popover: {
        title: 'Technicien',
        description: 'Technicien affecté à l\'ordre ; « — » tant que personne ne l\'est.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ro-flat-created"]',
      popover: {
        title: 'Créé le',
        description: 'Date et heure d\'ouverture de l\'ordre.',
        side: 'left',
      },
    },
  ];
}
