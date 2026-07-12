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

  /**
   * AI Draft Analysis Worker endpoint. During local dev this is the address
   * `wrangler dev` prints (http://localhost:8787). Swap for your deployed
   * Worker URL in environment.prod.ts.
   */
  aiWorkerUrl: 'http://localhost:8787',
  posthogApiKey: 'phc_AQ2xSx9eJ4ZdboyK3HR35FrJnd83CSKrd8rdWtGpueGL', // Add your PostHog Project API Key here to enable tracking
  posthogHost: 'https://us.i.posthog.com',
  buyMeACoffeeUrl: 'https://pages.razorpay.com/pl_TCTzdt49eRFUFF/view'
};
