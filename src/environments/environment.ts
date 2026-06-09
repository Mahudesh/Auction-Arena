/**
 * Development environment configuration.
 *
 * This is the DEFAULT file used by `ng serve` and `ng build --configuration development`.
 * For production builds, Angular swaps this file for `environment.prod.ts`
 * (see the `fileReplacements` block in angular.json).
 *
 * NOTE ON SECRETS: the Firebase web config below is NOT secret. These are public
 * client identifiers that ship to every browser. Real access control is enforced by
 * Firestore Security Rules — never by hiding these values. The truly secret credential
 * (the Admin SDK service-account key used by the FastAPI server) lives OUTSIDE this repo
 * and is git-ignored.
 */
export const environment = {
  production: false,
  firebase: {
    apiKey: 'AIzaSyADuNjgta7tpQK12Ht5wXrdMyptbKxbhNw',
    authDomain: 'collab-platform-8adc1.firebaseapp.com',
    projectId: 'collab-platform-8adc1',
    storageBucket: 'collab-platform-8adc1.firebasestorage.app',
    messagingSenderId: '380572784494',
    appId: '1:380572784494:web:8411f813739a7968a7d37f',
  },
};
