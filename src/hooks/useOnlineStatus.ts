import { useEffect, useState } from 'react';
import { Network } from '@capacitor/network';
import { isNativeApp } from '../lib/nativePlatform';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | undefined;
    let removeNativeListener: (() => void) | undefined;

    const handleOnline = () => {
      if (!active) return;
      setIsOnline((prev) => {
        if (!prev) {
          setJustReconnected(true);
          window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => {
            if (active) setJustReconnected(false);
          }, 3000);
        }
        return true;
      });
    };

    const handleOffline = () => {
      if (!active) return;
      setJustReconnected(false);
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (isNativeApp()) {
      void Network.getStatus()
        .then((status) => {
          if (active) setIsOnline(status.connected);
        })
        .catch(() => undefined);

      void Network.addListener('networkStatusChange', (status) => {
        if (!active) return;
        if (status.connected) {
          handleOnline();
        } else {
          handleOffline();
        }
      })
        .then((handle) => {
          removeNativeListener = () => {
            void handle.remove();
          };
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
      window.clearTimeout(reconnectTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      removeNativeListener?.();
    };
  }, []);

  return { isOnline, justReconnected };
}
