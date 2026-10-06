import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee du tableau de bord, carte par carte, dans l'ordre
 * de lecture de la page. Filtrees a l'execution (voir `TourService.start`)
 * selon ce qui est effectivement present/visible : panneau "Ordres" sans la
 * permission, bandeau de veille sans machine en veille, indicateurs ML hors
 * SUPER_ADMIN... Les selecteurs des cartes machines visent la PREMIERE carte.
 *
 * Les definitions des indicateurs suivent le calcul serveur
 * (`analytics.service.ts`) : les modifier ensemble.
 */
export function buildDashboardTourSteps(): DriveStep[] {
  return [
    // --- Cartes de synthese -------------------------------------------------
    {
      element: '[data-tour="stat-machines"]',
      popover: {
        title: 'Machines',
        description: 'Nombre total de machines suivies pour la société sélectionnée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="stat-orders"]',
      popover: {
        title: 'Ordres ouverts',
        description:
          'Ordres de réparation encore en cours (non clôturés). Le chiffre passe en orange dès qu\'il y en a au moins un.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="stat-events"]',
      popover: {
        title: 'Relevés récents',
        description:
          'Nombre de mesures reçues des capteurs en direct depuis l\'ouverture de la page. Il reste à 0 si aucune machine n\'émet.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="stat-errors"]',
      popover: {
        title: 'En défaut',
        description:
          'Machines actuellement en état « En défaut ». Le chiffre passe en rouge dès qu\'une machine est en panne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="sleep-banner"]',
      popover: {
        title: 'Machines en veille',
        description:
          'Machines volontairement mises hors-ligne (sommeil programmé ou manuel), pour ne pas les confondre avec une panne.',
        side: 'bottom',
      },
    },

    // --- Parc de machines ---------------------------------------------------
    {
      element: '[data-tour="machine-card"]',
      popover: {
        title: 'Carte machine',
        description:
          'Une carte par machine : nom, zone et ligne, et l\'état de son boîtier (Jetson) en ligne ou hors ligne. Cliquez sur la carte pour ouvrir le détail de la machine.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="machine-state"]',
      popover: {
        title: 'État de la machine',
        description:
          'En marche, Au repos, En défaut, Arrêt planifié, En veille, ou Télémétrie perdue quand le boîtier ne remonte plus de données.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-current"]',
      popover: {
        title: 'Courant',
        description:
          'Dernière intensité mesurée (en ampères) et sa tendance récente. La valeur passe en orange au-delà de 5 A et en rouge au-delà de 8 A. « — » signifie aucune mesure reçue.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-vibration"]',
      popover: {
        title: 'Vibration',
        description:
          'Dernier score de vibration et sa tendance. Orange au-delà de 0,5, rouge au-delà de 0,8 : une vibration qui monte annonce souvent une panne mécanique.',
        side: 'bottom',
      },
    },

    // --- Ordres et releves --------------------------------------------------
    {
      element: '[data-tour="orders"]',
      popover: {
        title: 'Ordres de réparation par machine',
        description:
          'Pour chaque machine : le dernier incident (code d\'erreur et description), le nombre d\'ordres, l\'ancienneté et la priorité la plus haute. « Tous les ordres » ouvre la liste complète.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="events"]',
      popover: {
        title: 'Flux des relevés',
        description:
          'Les 8 dernières mesures reçues en direct : machine, capteur, valeur et heure de réception.',
        side: 'left',
      },
    },

    // --- Analytique ---------------------------------------------------------
    {
      element: '[data-tour="analytics"]',
      popover: {
        title: 'Analytique',
        description: 'Les indicateurs de maintenance calculés sur les 30 derniers jours.',
        side: 'bottom',
      },
    },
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
          'Mean Time Between Failures : nombre moyen de jours entre deux pannes successives d\'une même machine. Plus il est élevé, plus le parc est fiable.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-alerts"]',
      popover: {
        title: 'Alertes',
        description:
          'Nombre total de relevés capteurs (courant, vibration…) enregistrés sur la période, toutes valeurs confondues. Leur évolution jour par jour est tracée dans le graphique ci-dessous.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kpi-ml"]',
      popover: {
        title: 'Modèle ML · taux d\'alerte',
        description:
          'Part des fenêtres de mesure que le modèle d\'IA juge anormales, comparée au budget visé. La couleur indique si le modèle est bien calibré.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="alerts-chart"]',
      popover: {
        title: 'Alertes par jour',
        description:
          'Nombre de relevés capteurs reçus chaque jour sur les 14 derniers jours : un creux signale des boîtiers silencieux, un pic une activité inhabituelle.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="alerts-facts"]',
      popover: {
        title: 'Ordres, ouverts, incohérences',
        description:
          'Ordres créés sur la période, ordres encore ouverts, et incohérences : réparations déclarées terminées alors que les capteurs montraient la machine toujours en panne (l\'ordre est alors rouvert). « Voir tout le détail » ouvre la page Analytique.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ml-health"]',
      popover: {
        title: 'Santé du modèle ML',
        description:
          'Mode du modèle (Actif : il ouvre des ordres ; Ombre : il observe seulement), version, fenêtres scorées, seuil et couverture, et les épisodes vérifiés par un humain pour mesurer sa fiabilité.',
        side: 'top',
      },
    },
  ];
}
