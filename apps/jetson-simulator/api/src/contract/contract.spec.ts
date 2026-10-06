import heartbeatFixture from '../../test/fixtures/heartbeat.json';
import visionFixture from '../../test/fixtures/vision.json';
import sensorsFixture from '../../test/fixtures/sensors.json';
import enrollmentFixture from '../../test/fixtures/enrollment.json';
import {
  COMPANY_TOKEN_HEADER,
  ENROLL_SECRET_HEADER,
  buildEnrollRequest,
  buildHeartbeat,
  buildSensorPayload,
  heartbeatTopic,
  sensorTopic,
} from './device-contract';

/**
 * TEST DE CONTRAT — le garde-fou anti-dérive.
 *
 * Le simulateur est en TypeScript, le vrai edge en Python : rien n'empêche
 * structurellement les deux de diverger. Ce test compare la sortie du
 * simulateur aux fixtures golden, de sorte qu'une dérive silencieuse devienne
 * un test rouge.
 *
 * On compare les CLÉS et les TYPES, pas les valeurs : le simulateur produit
 * évidemment d'autres mesures. C'est la forme du message qui doit rester
 * identique, puisque c'est elle qu'Excubia sait lire.
 */
const shapeOf = (o: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(o)
      .filter(([k]) => !k.startsWith('_'))
      .map(([k, v]) => [k, v === null ? 'null' : typeof v])
      .sort(([a], [b]) => a.localeCompare(b)),
  );

describe('contrat device', () => {
  describe('heartbeat', () => {
    const built = buildHeartbeat(
      {
        matricule: '2ea5a4dd-5c72-4955-a7c5-90307fdb02f8',
        label: 'walid-01',
        uptimeSeconds: 3600,
        cpuTempC: 51.5,
        cpuPercent: 12.4,
        memoryPercent: 38.2,
        camerasConfigured: 1,
        ocrActive: true,
      },
      1785600000123,
    );

    it('a exactement la forme du payload reel', () => {
      expect(shapeOf(built)).toEqual(shapeOf(heartbeatFixture.payload));
    });

    it('porte le matricule dans machine_id — nom de champ du vrai edge', () => {
      // Renommer ce champ serait plus lisible et casserait la fidelite.
      expect(built.machine_id).toBe('2ea5a4dd-5c72-4955-a7c5-90307fdb02f8');
    });

    it('horodate en SECONDES epoch, comme time.time() en Python', () => {
      // En millisecondes, Excubia et les fixtures dateraient les evenements
      // de l'an 58000 sans que rien ne proteste.
      expect(built.timestamp).toBe(1785600000.123);
    });

    it('publie sur le topic attendu', () => {
      expect(heartbeatTopic('abc')).toBe(
        heartbeatFixture._topic.replace('{matricule}', 'abc'),
      );
    });

    it('accepte les mesures indisponibles sans les inventer', () => {
      // Un Jetson sans capteur de temperature envoie null. Substituer une
      // valeur plausible serait fabriquer de la donnee.
      const partial = buildHeartbeat({
        matricule: 'm', label: 'l', uptimeSeconds: 1,
        cpuTempC: null, cpuPercent: null, memoryPercent: null,
        camerasConfigured: 0, ocrActive: false,
      });
      expect(partial.cpu_temp_c).toBeNull();
      expect(partial.memory_percent).toBeNull();
    });
  });

  describe('vision', () => {
    it('a exactement la forme du payload reel', () => {
      const built = buildSensorPayload('vision', 404, null);
      expect(shapeOf(built)).toEqual(shapeOf(visionFixture.payload));
    });

    it('conserve la redondance errorCode / error_code du payload reel', () => {
      const built = buildSensorPayload('vision', 404, null) as Record<string, string>;
      expect(built.errorCode).toBe(built.error_code);
      expect(built.error_text).toBe('ERROR #404');
    });
  });

  describe('capteurs consommes par Excubia', () => {
    it('current expose rms — le champ que lit le handler', () => {
      expect(shapeOf(buildSensorPayload('current', 12.4, 'A', 1785600000123)))
        .toEqual(shapeOf(sensorsFixture.current));
    });

    it('vibration expose anomaly_score, borne a [0,1]', () => {
      expect(shapeOf(buildSensorPayload('vibration', 0.42, 'g', 1785600000123)))
        .toEqual(shapeOf(sensorsFixture.vibration));
      expect((buildSensorPayload('vibration', 9, 'g') as { anomaly_score: number }).anomaly_score).toBe(1);
    });

    it('tower expose les trois couleurs, derivees de la mesure', () => {
      expect(shapeOf(buildSensorPayload('tower', 10, null, 1785600000123)))
        .toEqual(shapeOf(sensorsFixture.tower));
      // Une anomalie injectee doit reellement faire basculer au rouge, sinon
      // l'escalade ne se declencherait jamais dans un test.
      expect(buildSensorPayload('tower', 90, null)).toMatchObject({ red: true, green: false });
    });

    it('un type libre reste generique et lisible par Excubia', () => {
      expect(shapeOf(buildSensorPayload('temperature', 47.3, 'degC', 1785600000123)))
        .toEqual(shapeOf(sensorsFixture.generic));
    });

    it('publie sur le topic attendu', () => {
      expect(sensorTopic('abc', 'current')).toBe('excubia/machines/abc/current');
    });
  });

  describe('enrolement', () => {
    it('a la forme attendue par le serveur au premier demarrage', () => {
      const built = buildEnrollRequest({
        name: 'walid-01', jetsonIp: '192.168.1.40',
        sensors: ['current', 'vibration', 'tower', 'vision'],
      });
      expect(shapeOf(built)).toEqual(shapeOf(enrollmentFixture.request));
    });

    it('omet le matricule au premier demarrage, le presente ensuite', () => {
      // Envoyer un matricule vide ferait repondre 400 « matricule inconnu ».
      expect(buildEnrollRequest({ name: 'a', jetsonIp: '1', sensors: [] })).not.toHaveProperty('matricule');
      expect(buildEnrollRequest({ matricule: 'm', name: 'a', jetsonIp: '1', sensors: [] })).toHaveProperty('matricule', 'm');
    });

    it('les en-tetes et la reponse suivent le contrat serveur', () => {
      expect(ENROLL_SECRET_HEADER).toBe(enrollmentFixture._header);
      expect(COMPANY_TOKEN_HEADER).toBe(enrollmentFixture._companyTokenHeader);
      expect(enrollmentFixture.responseShape.status).toBe('DETECTED');
      expect(enrollmentFixture.responseShape.pairingCode).toBeTruthy();
    });
  });
});
