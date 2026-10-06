import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la Sante systeme, element par element, dans
 * l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) selon
 * ce qui est present : etat du modele IA inconnu, aucun boitier lie, aucun
 * heartbeat, aucune machine sans boitier... Les etapes « boitier » visent le
 * PREMIER element correspondant : constantes et capteurs peuvent donc venir
 * d'un boitier plus bas dans la liste si les premiers n'en ont pas.
 *
 * Seuils de couleur : `system-health.mapper.ts` ; etat du modele :
 * `ml-metrics.service.ts` et `ml-sidecar.client.ts` cote serveur.
 */
export function buildSystemHealthTourSteps(): DriveStep[] {
  return [
    {
      element: '[data-tour="health-refresh"]',
      popover: {
        title: 'Rafraîchir',
        description:
          'La page se met à jour seule toutes les 10 secondes tant que l\'onglet est visible (l\'heure de la dernière lecture est sous le titre). Ce bouton force une lecture immédiate.',
        side: 'left',
      },
    },

    // --- Serveur API -------------------------------------------------------------
    {
      element: '[data-tour="health-server"]',
      popover: {
        title: 'Serveur API',
        description:
          'Constantes du processus serveur qui a répondu : mémoire, durée de fonctionnement et environnement.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="server-heap"]',
      popover: {
        title: 'Mémoire (tas)',
        description:
          'Mémoire JavaScript utilisée sur celle réservée par le serveur. La barre juste en dessous passe en orange au-delà de 70 % et en rouge au-delà de 80 %.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="server-rss"]',
      popover: {
        title: 'Mémoire résidente (RSS)',
        description:
          'Mémoire totale occupée par le processus sur la machine. Une valeur qui grimpe sans redescendre d\'un jour à l\'autre peut signaler une fuite.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="server-uptime"]',
      popover: {
        title: 'Uptime',
        description:
          'Temps écoulé depuis le dernier démarrage du serveur. Une valeur courte inattendue signifie qu\'il a redémarré (plantage ou mise à jour).',
        side: 'right',
      },
    },
    {
      element: '[data-tour="server-node"]',
      popover: {
        title: 'Node.js',
        description: 'Version du moteur qui exécute le serveur, utile au support technique.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="server-platform"]',
      popover: {
        title: 'Plateforme',
        description: 'Système d\'exploitation sur lequel tourne le serveur.',
        side: 'right',
      },
    },

    // --- Base de donnees ------------------------------------------------------------
    {
      element: '[data-tour="db-machines"]',
      popover: {
        title: 'Machines',
        description: 'Machines déclarées en base pour la société sélectionnée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="db-events"]',
      popover: {
        title: 'Relevés',
        description:
          'Nombre total de mesures capteurs enregistrées depuis l\'origine. Il doit augmenter tant que des boîtiers émettent.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="db-orders"]',
      popover: {
        title: 'Ordres',
        description: 'Tous les ordres de réparation enregistrés, quel que soit leur état.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="db-open-orders"]',
      popover: {
        title: 'Ordres ouverts',
        description:
          'Ordres encore à traiter (ouverts, affectés ou en cours). Orange s\'il en reste, vert quand il n\'y en a aucun.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="db-users"]',
      popover: {
        title: 'Utilisateurs',
        description: 'Comptes enregistrés pour la société sélectionnée.',
        side: 'bottom',
      },
    },

    // --- Modele IA ----------------------------------------------------------------------
    {
      element: '[data-tour="ai-card"]',
      popover: {
        title: 'Modèle IA',
        description:
          'Le service de détection d\'anomalies interrogé par le serveur. Le liseré à gauche résume son état : vert tout va bien, orange incident récent, rouge hors service.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ai-version"]',
      popover: {
        title: 'Version et adresse',
        description:
          'Version du modèle chargé et adresse à laquelle le serveur le joint. « ML_SIDECAR_URL vide » : aucune adresse n\'est configurée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ai-status"]',
      popover: {
        title: 'Liaison',
        description:
          '« Lié et répond » : le serveur a obtenu un score de test. Rouge s\'il est injoignable, ne répond pas ou n\'a pas de modèle chargé ; gris s\'il n\'est pas configuré.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ai-mode"]',
      popover: {
        title: 'Mode',
        description:
          'Mode active : les anomalies détectées ouvrent des ordres. Mode shadow : le modèle note les mesures sans rien déclencher. « Scoring désactivé » : le modèle n\'est pas appelé du tout.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ai-probe"]',
      popover: {
        title: 'Score de test',
        description:
          'Temps de réponse du modèle au score de test envoyé lors du dernier contrôle. « — » : pas de réponse.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ai-breaker"]',
      popover: {
        title: 'Disjoncteur',
        description:
          'Après des échecs répétés, le serveur cesse d\'appeler le modèle pendant un moment : « Ouvert jusqu\'à » (orange) donne l\'heure de reprise. « Fermé » est l\'état normal.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ai-last-scored"]',
      popover: {
        title: 'Dernier score réel',
        description:
          'Ancienneté de la dernière fenêtre de mesures réellement notée par le modèle. « Jamais » ou une date lointaine : le modèle ne voit plus de données.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ai-unscored"]',
      popover: {
        title: 'Sans score',
        description:
          'Fenêtres de mesures des 15 dernières minutes restées sans score (hors démarrage). Rouge dès qu\'il y en a une : le modèle a échoué sur des données réelles.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ai-error"]',
      popover: {
        title: 'Dernière erreur',
        description: 'Message d\'erreur renvoyé lors du dernier contrôle du modèle, à transmettre au support.',
        side: 'top',
      },
    },

    // --- Boitiers -----------------------------------------------------------------------
    {
      element: '[data-tour="health-jetsons"]',
      popover: {
        title: 'Boîtiers liés',
        description:
          'Une carte par machine équipée d\'un boîtier (Jetson), avec son nombre entre parenthèses. Le liseré est vert si le boîtier est en ligne, rouge s\'il est hors ligne, gris sans aucun signal.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-meta"]',
      popover: {
        title: 'Identité du boîtier',
        description:
          'Machine équipée, puis zone, matricule du boîtier, dernière adresse IP connue et date d\'enregistrement.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-presence"]',
      popover: {
        title: 'Présence',
        description:
          'En ligne (vert) avec l\'âge du dernier signal de vie, ou Hors ligne (rouge) depuis la durée indiquée. « Aucun heartbeat » : le boîtier n\'a jamais émis.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="jetson-machine-status"]',
      popover: {
        title: 'État de la machine',
        description:
          'État de la machine équipée (En marche, Arrêtée, En défaut...), indépendant de la présence du boîtier.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="jetson-uptime"]',
      popover: {
        title: 'Uptime du boîtier',
        description: 'Temps depuis le dernier démarrage du boîtier, d\'après son dernier signal de vie.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-temp"]',
      popover: {
        title: 'Température',
        description:
          'Température du processeur du boîtier. Orange au-delà de 60 °C, rouge au-delà de 75 °C : vérifier la ventilation.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-cpu"]',
      popover: {
        title: 'CPU',
        description: 'Charge du processeur du boîtier. Orange au-delà de 60 %, rouge au-delà de 80 %.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-memory"]',
      popover: {
        title: 'Mémoire',
        description: 'Mémoire utilisée sur le boîtier. Orange au-delà de 60 %, rouge au-delà de 80 %.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-sensors"]',
      popover: {
        title: 'Capteurs et caméras',
        description:
          'Capteurs déclarés sur le boîtier (courant, vibration, colonne lumineuse, vision), plus le nombre de caméras et l\'OCR quand ils sont actifs.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="jetson-link"]',
      popover: {
        title: 'Interface du boîtier',
        description:
          'Ouvre dans un nouvel onglet l\'interface locale du boîtier (port 8080). Il faut être sur le même réseau que lui.',
        side: 'top',
      },
    },

    // --- Machines sans boitier -------------------------------------------------------
    {
      element: '[data-tour="health-unequipped"]',
      popover: {
        title: 'Machines sans boîtier',
        description:
          'Machines déclarées mais sans boîtier lié : elles ne remontent aucune mesure. Cliquez sur un nom pour ouvrir sa fiche machine.',
        side: 'top',
      },
    },
  ];
}
