import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.expensa.app',
  appName: 'Expensa',
  webDir: 'dist',
  server: {
    // The APK loads the deployed Expensa web app and its existing production backend.
    // Keep the URL on HTTPS; do not place Supabase secrets in this configuration.
    url: 'https://ledger-c88p.onrender.com',
    cleartext: false,
    allowNavigation: ['ledger-c88p.onrender.com'],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
