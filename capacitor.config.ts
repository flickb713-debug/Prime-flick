import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.flickwebstudio.primeflick',
  appName: 'PRIME FLICK',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'prime-flick.ethiodeploy.app',
      'prime-flick-47b80.firebaseapp.com',
      'prime-flick-47b80.web.app',
      '*.googleapis.com',
      'accounts.google.com',
    ],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1100,
      launchAutoHide: true,
      launchFadeOutDuration: 250,
      backgroundColor: '#000000',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#000000',
    },
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: true,
        twitter: false,
        telegram: false,
        linkedin: false,
        tiktok: false,
      },
    },
  },
  android: {
    backgroundColor: '#000000',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
