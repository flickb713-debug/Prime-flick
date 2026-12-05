import { useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { isNativeApp } from '../lib/nativePlatform';

export function useAndroidBackNavigation(onBack: () => boolean): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isNativeApp()) return;
    let active = true;
    let removeListener: (() => void) | undefined;

    void CapacitorApp.addListener('backButton', () => {
      if (!active) return;
      const handled = onBackRef.current();
      if (!handled) {
        void CapacitorApp.exitApp().catch(() => undefined);
      }
    })
      .then((handle) => {
        if (active) {
          removeListener = () => {
            void handle.remove();
          };
        } else {
          void handle.remove();
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      removeListener?.();
    };
  }, []);
}
