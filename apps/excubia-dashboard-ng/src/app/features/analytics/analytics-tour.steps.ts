import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la page Analytique, element par element, dans
 * l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) selon
 * ce qui est present : filtre Technicien sans le droit `user:read`, bouton
 * « Effacer les filtres » sans filtre actif, graphiques vides... Les etapes
 * « ligne » visent la PREMIERE ligne de chaque tableau.
 *
 * Les definitions suivent le calcul serveur (`analytics.service.ts`) : les
 * modifier ensemble.
 */
export function buildAnalyticsTourSteps(): DriveStep[] {
  return [
    // --- En-tete : exports et rafraichissement -------------------------------
    {
      element: '[data-tour="export-pdf"]',
      popover: {
        title: 'Export PDF',
        description:
          'Génère un rapport PDF de ce qui est affiché : indicateurs, graphiques et tableaux, avec la période et les filtres actifs en en-tête.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="export-csv"]',
      popover: {
        title: 'Export Excel (CSV)',
        description:
          'Télécharge les mêmes chiffres au format tableur, pour les retravailler dans Excel.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="refresh"]',
      popover: {
        title: 'Rafraîchir',
        description:
          'Relit les indicateurs auprès du serveur avec les filtres actuels. Les chiffres se rechargent aussi d\'eux-mêmes à chaque changement de filtre ou de société.',
        side: 'left',
      },
    },

    // --- Filtres --------------------------------------------------------------
    {
      element: '[data-tour="filter-period"]',
      popover: {
        title: 'Période',
        description:
          'Fenêtre analysée : aujourd\'hui, les 7, 30 ou 90 derniers jours jusqu\'à maintenant, ou « Personnalisée » pour choisir deux dates (jours entiers). Un ordre compte dans la période selon sa date d\'ouverture.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="filter-zone"]',
      popover: {
        title: 'Zone',
        description:
          'Limite tous les chiffres aux machines d\'une zone. La liste des machines à côté se réduit alors à cette zone.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="filter-machine"]',
      popover: {
        title: 'Machine',
        description: 'Analyse une seule machine. Tapez dans la liste pour la retrouver par son nom.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="filter-user"]',
      popover: {
        title: 'Technicien',
        description:
          'Ne garde que les ordres affectés à ce technicien. Il ne s\'applique pas au compteur d\'alertes ni à leurs graphiques, qui ne dépendent pas d\'une personne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="filter-priority"]',
      popover: {
        title: 'Priorité',
        description:
          'Ne garde que les ordres de cette priorité (Basse à Critique). Comme le filtre Technicien, il ne change pas le compteur d\'alertes.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="filter-clear"]',
      popover: {
        title: 'Effacer les filtres',
        description: 'Retire zone, machine, technicien et priorité d\'un coup ; la période est conservée.',
        side: 'bottom',
      },
    },

    // --- Indicateurs -----------------------------------------------------------
    {
      element: '[data-tour="kpi-downtime"]',
      popover: {
        title: 'Temps d\'arrêt',
        description:
          'Temps total d\'immobilisation : somme, pour chaque ordre résolu, du délai entre son ouverture et sa résolution. Passe en rouge au-delà de 8 h.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-mttr"]',
      popover: {
        title: 'MTTR moyen',
        description:
          'Mean Time To Repair : temps moyen pour résoudre une panne, de l\'ouverture de l\'ordre à sa résolution. Plus il est bas, mieux c\'est ; orange au-delà de 30 min.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-mtbf"]',
      popover: {
        title: 'MTBF moyen',
        description:
          'Mean Time Between Failures : nombre moyen de jours entre deux ordres successifs d\'une même machine. Plus il est élevé, plus le parc est fiable ; rouge sous 2 jours.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-alerts"]',
      popover: {
        title: 'Alertes',
        description:
          'Nombre d\'événements capteurs enregistrés sur la période, tous capteurs confondus, pour la zone ou la machine choisie. Leur répartition est détaillée dans les graphiques ci-dessous.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-orders"]',
      popover: {
        title: 'Ordres créés',
        description: 'Ordres de réparation ouverts pendant la période, quel que soit leur état actuel.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-open"]',
      popover: {
        title: 'Ordres ouverts',
        description:
          'Parmi eux, ceux qui ne sont pas encore résolus (ouverts, affectés ou en cours). Orange s\'il en reste, vert quand tout est traité.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-resolved"]',
      popover: {
        title: 'Ordres résolus',
        description:
          'Ordres de la période qui ont une date de résolution : ce sont eux qui alimentent le temps d\'arrêt et le MTTR.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-inconsistencies"]',
      popover: {
        title: 'Incohérences',
        description:
          'Réparations déclarées terminées alors que les capteurs montraient la machine toujours en panne : l\'ordre est alors rouvert. Rouge dès qu\'il y en a une, vert sinon.',
        side: 'bottom',
      },
    },

    // --- Graphiques --------------------------------------------------------------
    {
      element: '[data-tour="chart-alerts-day"]',
      popover: {
        title: 'Alertes par jour',
        description:
          'Nombre d\'événements capteurs reçus chaque jour de la période (jour au format mois-jour). Un pic signale une journée anormale à investiguer.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="chart-downtime-day"]',
      popover: {
        title: 'Temps d\'arrêt par jour',
        description:
          'Minutes d\'immobilisation des ordres résolus, rangées au jour d\'ouverture de l\'ordre. Une barre haute désigne une panne longue ou plusieurs pannes le même jour.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="chart-alerts-type"]',
      popover: {
        title: 'Alertes par type de capteur',
        description:
          'Les mêmes événements répartis par capteur (courant, vibration, colonne lumineuse, vision...) : montre quel type de mesure remonte le plus.',
        side: 'top',
      },
    },

    // --- Tableau par machine ---------------------------------------------------
    {
      element: '[data-tour="machine-table"]',
      popover: {
        title: 'Performance par machine',
        description:
          'Une ligne par machine ayant eu au moins un ordre sur la période, triée par temps d\'arrêt décroissant. Cliquez sur un en-tête de colonne pour trier autrement.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="machine-table-head"]',
      popover: {
        title: 'Colonnes',
        description:
          'Ordres : nombre d\'ordres de la machine. Arrêt total : somme des durées des ordres résolus, en rouge au-delà de 2 h. MTTR : temps moyen de résolution, en orange au-delà de 30 min.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-row-status"]',
      popover: {
        title: 'Statut',
        description:
          'État ACTUEL de la machine (En marche, Arrêtée, En défaut...), pas celui de la période : utile pour repérer une machine qui cumule les arrêts et reste en panne.',
        side: 'left',
      },
    },

    // --- Tableau par technicien ------------------------------------------------
    {
      element: '[data-tour="tech-table"]',
      popover: {
        title: 'Performance par technicien',
        description:
          'Une ligne par technicien à qui des ordres de la période ont été affectés, du MTTR le plus court au plus long.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="tech-table-head"]',
      popover: {
        title: 'Colonnes',
        description:
          'Zone : celle du technicien. Ordres : ordres affectés. Résolus : ceux passés à Résolu, Vérifié ou Clôturé. MTTR : temps moyen de résolution, orange au-delà de 30 min.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="tech-row-success"]',
      popover: {
        title: 'Réussite',
        description:
          'Part de ses ordres dont la réparation a été confirmée par les capteurs. Orange sous 90 %, rouge sous 70 %.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="tech-row-inconsistencies"]',
      popover: {
        title: 'Incohérences du technicien',
        description:
          'Ses réparations déclarées terminées mais démenties par les capteurs (ordre rouvert). En rouge dès la première : à revoir avec lui.',
        side: 'left',
      },
    },
  ];
}
