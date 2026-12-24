export type PushCapabilityStatus =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported'
  | 'missing_vapid';

export const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

export function getPushCapabilityStatus(): PushCapabilityStatus {
  if (!isPushSupported()) return 'unsupported';
  if (!vapidPublicKey || vapidPublicKey.includes('your-vapid-public-key')) {
    return 'missing_vapid';
  }
  return Notification.permission as PushCapabilityStatus;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Device';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Device';
  if (/Windows/i.test(ua)) return 'Windows Browser';
  if (/Macintosh/i.test(ua)) return 'macOS Browser';
  if (/Linux/i.test(ua)) return 'Linux Browser';
  return 'Web Browser';
}

export interface BrowserPushKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel: string;
  userAgent: string;
}

export async function subscribeToWebPush(): Promise<{
  subscription?: BrowserPushKeys;
  error?: string;
}> {
  if (!isPushSupported()) {
    return { error: 'Web Push is not supported in this browser. Using in-app notifications.' };
  }
  if (!vapidPublicKey || vapidPublicKey.includes('your-vapid-public-key')) {
    return { error: 'VAPID public key is not configured.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { error: 'Notification permission was denied. In-app fallback remains active.' };
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  let sub = await registration.pushManager.getSubscription();
  if (!sub) {
    sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';
  if (!sub.endpoint || !p256dh || !auth) {
    return { error: 'Browser returned an incomplete push subscription.' };
  }

  return {
    subscription: {
      endpoint: sub.endpoint,
      p256dh,
      auth,
      deviceLabel: detectDeviceLabel(),
      userAgent: navigator.userAgent,
    },
  };
}

export async function unsubscribeFromWebPush(): Promise<string | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}
