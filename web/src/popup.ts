import { api } from './api.ts';
import type { Architecture, Format } from './types.ts';

export interface PopupResult {
  ok: boolean;
  toneId?: number;
  canceled?: boolean;
  error?: string;
}

/**
 * Opens the TONE3000 OAuth flow in a popup. The server's /callback page posts the result back
 * to this window. With selectTone the user browses the full TONE3000 catalog and picks a tone.
 */
export async function openTone3000Popup(options: {
  selectTone: boolean;
  format?: Format;
  architecture?: Architecture;
}): Promise<PopupResult> {
  const width = Math.min(1100, Math.floor(window.innerWidth * 0.9));
  const height = Math.floor(window.innerHeight * 0.9);
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;
  // Open synchronously (before awaiting) so popup blockers treat it as user-initiated.
  const popup = window.open('about:blank', 'tone3000', `width=${width},height=${height},left=${left},top=${top}`);
  if (!popup) {
    throw new Error('The popup was blocked. Allow popups for this site and try again.');
  }

  try {
    const { url } = await api.authorizeUrl(options);
    popup.location.href = url;
  } catch (e) {
    popup.close();
    throw e;
  }

  return new Promise<PopupResult>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 't3k_callback') return;
      cleanup();
      resolve(event.data as PopupResult);
    };
    const timer = setInterval(() => {
      if (popup.closed) {
        cleanup();
        resolve({ ok: false, canceled: true });
      }
    }, 500);
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
    };
    window.addEventListener('message', onMessage);
  });
}
