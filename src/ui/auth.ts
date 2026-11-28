/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  createClient,
  type SupabaseClient,
  type Session,
  type AuthResponse,
} from '@supabase/supabase-js';

/**
 * Orígenes autorizados para recibir credenciales OAuth mediante postMessage.
 * Protege contra token injection y Session Fixation.
 */
export const ALLOWED_ORIGINS = [
  'https://design.penpot.app',
  'https://oim.media',
  'https://plugins.oim.media',
  // Local dev servers only: a production build must not accept a session from a page on localhost.
  ...((import.meta as any).env?.DEV ? ['http://localhost:5173', 'http://localhost:5190'] : []),
];

export interface SupabaseAuthConfig {
  url?: string;
  anonKey?: string;
  supabaseClient?: SupabaseClient;
}

export interface AuthCallbacks {
  onAuthStateChange: (session: Session | null) => void;
  onError?: (msg: string) => void;
}

export interface OAuthCallbacks {
  onError?: (msg: string) => void;
  onWaiting?: () => void;
  onComplete?: () => void;
}

let supabaseInstance: SupabaseClient | null = null;
let currentSession: Session | null = null;
let activePopup: Window | null = null;

/**
 * Obtiene el cliente Supabase activo o null si no se ha inicializado.
 */
export function getSupabaseClient(): SupabaseClient | null {
  return supabaseInstance;
}

/**
 * Inicializa el cliente Supabase y registra el observador de cambios de sesión.
 */
export function initSupabaseAuth(
  callbacks: AuthCallbacks,
  config?: SupabaseAuthConfig
): SupabaseClient | null {
  if (config?.supabaseClient) {
    supabaseInstance = config.supabaseClient;
  } else {
    const url =
      config?.url ||
      (typeof import.meta !== 'undefined' ? (import.meta as any).env?.VITE_SUPABASE_URL : undefined) ||
      '';
    const anonKey =
      config?.anonKey ||
      (typeof import.meta !== 'undefined'
        ? (import.meta as any).env?.VITE_SUPABASE_ANON_KEY
        : undefined) ||
      '';

    if (!url || !anonKey) {
      callbacks.onError?.(
        'The plugin is missing the VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables.'
      );
      return null;
    }

    try {
      supabaseInstance = createClient(url, anonKey);
    } catch (err: any) {
      callbacks.onError?.(`Error creating Supabase client: ${err?.message || err}`);
      return null;
    }
  }

  if (supabaseInstance) {
    supabaseInstance.auth.onAuthStateChange((_event, session) => {
      currentSession = session;
      callbacks.onAuthStateChange(session);
    });
  }

  return supabaseInstance;
}

/**
 * Abre un popup de autenticación centrado y escucha la sesión devuelta por postMessage
 * validando tanto `event.source` como `ALLOWED_ORIGINS`.
 */
function openAuthPopup(
  targetUrl: string,
  windowName: string,
  callbacks?: OAuthCallbacks
): void {
  if (!supabaseInstance) {
    callbacks?.onError?.('Supabase is not initialized.');
    return;
  }

  if (activePopup && !activePopup.closed) {
    activePopup.focus();
    return;
  }

  callbacks?.onWaiting?.();

  try {
    const w = 520;
    const h = 620;
    const screenWidth = typeof window !== 'undefined' && window.screen ? window.screen.width : 1024;
    const screenHeight = typeof window !== 'undefined' && window.screen ? window.screen.height : 768;
    const left = Math.max(0, (screenWidth - w) / 2);
    const top = Math.max(0, (screenHeight - h) / 2);

    if (typeof window === 'undefined' || !window.open) {
      throw new Error('This environment does not support opening pop-up windows.');
    }

    const popup = window.open(
      targetUrl,
      windowName,
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
    );

    if (!popup) {
      throw new Error(
        'The browser blocked the pop-up. Allow pop-ups for Penpot and try again.'
      );
    }

    activePopup = popup;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (pollTimer) clearInterval(pollTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', messageHandler);
      }
      activePopup = null;
    };

    const messageHandler = async (evt: MessageEvent) => {
      if (evt.source && evt.source !== popup) return;
      if (!ALLOWED_ORIGINS.includes(evt.origin)) return;
      if (!evt.data || evt.data.type !== 'SUPABASE_OAUTH_SESSION') return;

      const { session } = evt.data;
      if (!session || !session.access_token || !session.refresh_token) return;

      try {
        const { error: sessionError } = await supabaseInstance!.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });

        if (sessionError) throw sessionError;
        callbacks?.onComplete?.();
      } catch (err: any) {
        callbacks?.onError?.(`Error restoring session: ${err?.message || err}`);
      } finally {
        cleanup();
      }
    };

    window.addEventListener('message', messageHandler);

    pollTimer = setInterval(async () => {
      if (popup.closed) {
        cleanup();
        const session = await getCurrentSession();
        if (session) {
          callbacks?.onComplete?.();
        } else {
          callbacks?.onError?.('Authentication window closed before sign-in was completed.');
        }
      }
    }, 800);
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'Error opening the authentication window.');
  }
}

/**
 * Delega el inicio de sesión con correo y contraseña al portal oficial de OIM (`oim.media/#/auth`),
 * heredando Cloudflare Turnstile, políticas, verificación de edad y modo solo-invitación.
 */
export function signInWithOimPopup(
  callbacks?: OAuthCallbacks,
  studioBaseUrl = 'https://oim.media'
): void {
  const base = studioBaseUrl.replace(/\/+$/, '');
  const callbackUrl = `${base}/#/auth-callback`;
  const authUrl = `${base}/?return_to=${encodeURIComponent(callbackUrl)}#/auth`;
  openAuthPopup(authUrl, 'oim-account-auth', callbacks);
}

/**
 * Inicia el flujo de autenticación con Google vía ventana emergente (popup)
 * para evitar bloqueos de iframes de terceros en Penpot.
 */
export async function signInWithGoogleOAuth(callbacks?: OAuthCallbacks): Promise<void> {
  if (!supabaseInstance) {
    callbacks?.onError?.('Supabase is not initialized.');
    return;
  }

  try {
    // En local se usa el callback directo en localhost:5190 para evitar dependencias de despliegue
    const isLocal =
      typeof window !== 'undefined' &&
      typeof window.location !== 'undefined' &&
      window.location?.hostname === 'localhost';
    const redirectUrl =
      isLocal && window.location?.origin
        ? `${window.location.origin}/auth-callback.html`
        : 'https://oim.media/auth-callback';

    // skipBrowserRedirect: true devuelve la URL sin recargar el iframe del plugin
    const { data, error } = await supabaseInstance.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
        skipBrowserRedirect: true,
      },
    });

    if (error) throw error;
    if (!data?.url) {
      throw new Error('Supabase authentication URL was not received.');
    }

    openAuthPopup(data.url, 'oim-google-auth', callbacks);
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'Error signing in with Google.');
  }
}

/**
 * Cierra la sesión activa en Supabase.
 */
export async function signOut(): Promise<{ error: any }> {
  if (!supabaseInstance) {
    currentSession = null;
    return { error: null };
  }
  const result = await supabaseInstance.auth.signOut();
  currentSession = null;
  return result;
}

/**
 * Obtiene la sesión actual de forma asíncrona.
 */
export async function getCurrentSession(): Promise<Session | null> {
  if (currentSession) return currentSession;
  if (!supabaseInstance) return null;
  try {
    const { data } = await supabaseInstance.auth.getSession();
    currentSession = data.session;
    return currentSession;
  } catch {
    return null;
  }
}

/**
 * Extrae tokens de autenticación de una URL o fragmento hash de Supabase.
 */
export function parseAuthUrl(urlOrHash: string): { access_token: string; refresh_token: string } | null {
  if (!urlOrHash) return null;
  const tokenIndex = urlOrHash.indexOf('access_token=');
  if (tokenIndex === -1) return null;
  const rawParams = urlOrHash.substring(tokenIndex);
  const params = new URLSearchParams(rawParams.split('&').filter((p) => !p.includes('/')).join('&'));
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (access_token && refresh_token) {
    return { access_token, refresh_token };
  }
  return null;
}

/**
 * Establece la sesión en Supabase a partir de tokens dados.
 */
export async function setSessionFromTokens(tokens: {
  access_token: string;
  refresh_token: string;
}): Promise<AuthResponse> {
  if (!supabaseInstance) {
    throw new Error('Supabase is not initialized.');
  }
  return supabaseInstance.auth.setSession(tokens);
}

export function _resetAuthStateForTesting(): void {
  activePopup = null;
  currentSession = null;
  supabaseInstance = null;
}

// Aliases para máxima compatibilidad con distintas convenciones de nombres
export const loginWithOim = signInWithOimPopup;
export const loginWithGoogle = signInWithGoogleOAuth;
