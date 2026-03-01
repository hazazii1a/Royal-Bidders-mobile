import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.royalbidders.app',
  appName: 'Royal Bidders',
  // webDir is required by Capacitor but we use server.url so it's not used for builds
  webDir: 'out',
  server: {
    // Point to your live deployed URL so the Next.js server runs normally
    // This means Middleware, Firebase, and all features work perfectly
    url: 'https://royal-bidders.vercel.app',
    cleartext: false,
  },
  plugins: {
    StatusBar: {
      style: 'Dark',
      backgroundColor: '#131429',
      overlaysWebView: true, // App extends behind the status bar for full-screen look
    },
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: '#131429',
      androidSplashResourceName: 'splash',
      showSpinner: false,
    },
    Keyboard: {
      // Prevent keyboard from resizing the game layout
      resize: 'none',
      style: 'dark',
    },
  },
  android: {
    // Allow mixed content for development; remove for production
    allowMixedContent: false,
    // Better WebView performance
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
  },
};

export default config;
