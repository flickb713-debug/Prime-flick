import { useCallback, useEffect, useState } from 'react';
import { isNativeApp, isStandaloneDisplayMode } from '../lib/nativePlatform';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneDisplayMode());
  const [installing, setInstalling] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  const isIOS =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as unknown as { MSStream?: unknown }).MSStream;

  const isNative = isNativeApp();

  useEffect(() => {
    const syncDisplayMode = () => {
      setIsInstalled(isStandaloneDisplayMode());
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
      setShowInstructions(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    mediaQuery.addEventListener?.('change', syncDisplayMode);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener?.('change', syncDisplayMode);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (isInstalled || isNative) return;
    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
          setIsInstalled(true);
        }
      } catch {
        setShowInstructions(true);
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowInstructions(true);
  }, [deferredPrompt, isInstalled, isNative]);

  const dismissInstructions = useCallback(() => {
    setShowInstructions(false);
  }, []);

  return {
    canShowInstallUi: !isInstalled && !isNative,
    hasNativePrompt: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    installing,
    showInstructions,
    triggerInstall,
    dismissInstructions,
  };
}
