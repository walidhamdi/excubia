import { registerRootComponent } from 'expo';
import notifee from '@notifee/react-native';

import App from './App';
import { handleNotifeeEvent } from './src/services/pushService';

// Veille des alertes : le service de premier plan garde le JS — et donc le
// socket — vivant en arrière-plan. La promesse ne se résout jamais : le
// service tourne jusqu'à `stopWatch()` (déconnexion).
notifee.registerForegroundService(() => new Promise(() => {}));
// Actions « Plus tard » / « Voir » appuyées application en arrière-plan.
notifee.onBackgroundEvent(async (e) => { handleNotifeeEvent(e) });

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
