/**
 * Production environment configuration.
 *
 * Angular automatically swaps `environment.ts` for this file during a production build
 * (see `fileReplacements` in angular.json). Import sites always import from
 * `environments/environment` — they never reference this file directly.
 *
 * In a real company setup you would point this at a SEPARATE Firebase project
 * (e.g. `auction-arena-prod`) so dev experiments never touch production data.
 * For this learning project we reuse the same project, but the file is kept separate
 * so the professional pattern is in place from day one.
 */
export const environment = {
  production: true,
  firebase: {
    apiKey: 'AIzaSyADuNjgta7tpQK12Ht5wXrdMyptbKxbhNw',
    authDomain: 'collab-platform-8adc1.firebaseapp.com',
    projectId: 'collab-platform-8adc1',
    storageBucket: 'collab-platform-8adc1.firebasestorage.app',
    messagingSenderId: '380572784494',
    appId: '1:380572784494:web:8411f813739a7968a7d37f',
  },

  /**
   * AI Draft Analysis Worker endpoint (deployed via `wrangler deploy`).
   * VERIFY this matches the URL the deploy command prints.
   */
  aiWorkerUrl: 'https://auction-arena-ai.arenahub.workers.dev',
  posthogApiKey: 'phc_AQ2xSx9eJ4ZdboyK3HR35FrJnd83CSKrd8rdWtGpueGL', // Add your PostHog Project API Key here to enable tracking in production
  posthogHost: 'https://us.i.posthog.com',
  buyMeACoffeeUrl: 'https://pages.razorpay.com/pl_TCTzdt49eRFUFF/view'
};
