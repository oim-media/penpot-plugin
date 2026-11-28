/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OIM_PACKAGE_FIELDS } from '@oim-media/core/api';
import { packageOimBinary, translateSlotText, consumeAiQuota, translateMultipleSlots } from './api';
import {
  initSupabaseAuth,
  signInWithOimPopup,
  signInWithGoogleOAuth,
  signOut,
  getCurrentSession,
  parseAuthUrl,
  setSessionFromTokens,
  ALLOWED_ORIGINS,
  _resetAuthStateForTesting,
} from './auth';

describe('OIM API Client (src/ui/api.ts)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    _resetAuthStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('packageOimBinary', () => {
    it('debe lanzar error si no se provee token', async () => {
      const imageBytes = new Uint8Array([1, 2, 3]);
      const metadata = { oim_id: 'test' };

      await expect(packageOimBinary(imageBytes, metadata, '')).rejects.toThrow(
        'Authentication required: you must sign in to OIM.'
      );
    });

    it('debe enviar FormData con OIM_PACKAGE_FIELDS.file y metadata con Authorization: Bearer', async () => {
      const imageBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
      const metadata = { oim_id: 'test-package-1', slots: [] };
      const mockBlob = new Blob([new Uint8Array([99, 88, 77])], { type: 'image/png' });

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => mockBlob,
      });
      globalThis.fetch = fetchMock;

      const { blob, downloadFileName } = await packageOimBinary(
        imageBytes,
        metadata,
        'package-jwt-token',
        'banner_promocional.png'
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.oim.media/v1/oim/package');
      expect(options.method).toBe('POST');
      expect(options.headers).toMatchObject({
        Authorization: 'Bearer package-jwt-token',
      });

      const body = options.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      expect(body.has(OIM_PACKAGE_FIELDS.file)).toBe(true);
      expect(body.has(OIM_PACKAGE_FIELDS.metadata)).toBe(true);
      expect(body.get(OIM_PACKAGE_FIELDS.metadata)).toBe(JSON.stringify(metadata));

      expect(blob).toBe(mockBlob);
      expect(downloadFileName).toBe('banner_promocional.oim.png');
    });

    it('debe soportar number[] para imageBytes y nombre de archivo por defecto', async () => {
      const imageArray = [137, 80, 78, 71];
      const metadata = { test: true };
      const mockBlob = new Blob();

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: async () => mockBlob,
      });

      const { downloadFileName } = await packageOimBinary(imageArray, metadata, 'token');
      expect(downloadFileName).toBe('oim_export.oim.png');
    });

    it('debe lanzar error cuando el servidor devuelve error HTTP', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => ({ error: 'Fallo al inyectar chunk tEXt' }),
      });

      await expect(packageOimBinary([1, 2, 3], {}, 'token')).rejects.toThrow(
        /Fallo al inyectar chunk tEXt/
      );
    });
  });

  describe('consumeAiQuota', () => {
    it('debe lanzar error si no se provee token', async () => {
      await expect(consumeAiQuota('')).rejects.toThrow(
        'Authentication required: you must sign in to OIM to translate.'
      );
    });

    it('debe lanzar error de sesión si el servidor responde 401', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      });

      await expect(consumeAiQuota('token-invalido')).rejects.toThrow(
        'Session expired or unauthorized. Sign in to OIM again.'
      );
    });

    it('debe lanzar error si la cuota de IA está agotada (allowed: false)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          allowed: false,
          remaining: 0,
          plan: 'Free',
          maxQuota: 10,
        }),
      });

      await expect(consumeAiQuota('token-sin-cuota')).rejects.toThrow(
        /AI quota exhausted for your plan \(Free\)/
      );
    });

    it('debe retornar resultado exitoso si la cuota permite la consulta (allowed: true)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          allowed: true,
          remaining: 49,
          plan: 'Pro',
          maxQuota: 50,
        }),
      });

      const res = await consumeAiQuota('token-valido');
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(49);
      expect(res.plan).toBe('Pro');
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/v1/ai/quota'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer token-valido',
          }),
        })
      );
    });
  });

  describe('translateSlotText', () => {
    it('debe lanzar error si no se provee token', async () => {
      await expect(translateSlotText('Hola', 'es', 'en', '')).rejects.toThrow(
        'Authentication required: you must sign in to OIM to translate.'
      );
    });

    it('no debe consumir cuota ni traducir si el texto está vacío o el idioma origen es igual al destino', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;

      expect(await translateSlotText('', 'es', 'en', 'token')).toBe('');
      expect(await translateSlotText('   ', 'es', 'en', 'token')).toBe('   ');
      expect(await translateSlotText('Hola', 'es', 'es', 'token')).toBe('Hola');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('debe consumir cuota en backend y luego retornar traducción del editor', async () => {
      globalThis.fetch = vi.fn()
        // 1. Llamada a /v1/ai/quota
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ allowed: true, remaining: 10, plan: 'Pro', maxQuota: 50 }),
        })
        // 2. Llamada a Google Translate
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ translatedText: 'Hello world' }),
        });

      const res = await translateSlotText('Hola mundo', 'es', 'en', 'trans-token');
      expect(res).toBe('Hello world');
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
      const [url, init] = (globalThis.fetch as any).mock.calls[1];
      expect(url).toBe('https://studio.oim.media/api/translate');
      expect(JSON.parse(init.body)).toEqual({ text: 'Hola mundo', targetLang: 'en', sourceLang: 'es' });
      expect(init.headers.Authorization).toBe('Bearer trans-token');
    });

    it('debe rechazar si la cuota de IA está agotada y no realizar traducción', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ allowed: false, remaining: 0, plan: 'Free', maxQuota: 0 }),
      });

      await expect(translateSlotText('Texto importante', 'es', 'fr', 'trans-token')).rejects.toThrow(
        /AI quota exhausted/
      );
      // Solo 1 llamada (a la cuota), no llegó a Google Translate
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('translateMultipleSlots', () => {
    it('debe consumir cuota 1 sola vez y traducir todos los textos del lote', async () => {
      globalThis.fetch = vi.fn()
        // 1. Cuota
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ allowed: true, remaining: 10, plan: 'Pro', maxQuota: 50 }),
        })
        // 2. Traducción 1
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ translatedText: 'Hello' }),
        })
        // 3. Traducción 2
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ translatedText: 'World' }),
        });

      const items = [
        { id: 'slot-1', text: 'Hola' },
        { id: 'slot-2', text: 'Mundo' },
      ];

      const res = await translateMultipleSlots(items, 'es', 'en', 'valid-token');
      expect(res.get('slot-1')).toBe('Hello');
      expect(res.get('slot-2')).toBe('World');
      expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    });

    it('waits out the per-minute limit of the editor and retries', async () => {
      vi.useFakeTimers();
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ allowed: true }) })
        .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => '5' } })
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ translatedText: 'Hello' }) });
      const pending = translateMultipleSlots([{ id: 'a', text: 'Hola' }], 'es', 'en', 't');
      await vi.advanceTimersByTimeAsync(5000);
      expect((await pending).get('a')).toBe('Hello');
      vi.useRealTimers();
    });
  });
});

describe('Supabase Auth Module (src/ui/auth.ts)', () => {
  let mockWindow: any;
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    mockWindow = new EventTarget() as any;
    mockWindow.screen = { width: 1920, height: 1080 };
    mockWindow.open = vi.fn();
    (globalThis as any).window = mockWindow;
  });

  afterEach(() => {
    (globalThis as any).window = originalWindow;
    vi.restoreAllMocks();
  });

  it('debe exportar la lista de ALLOWED_ORIGINS estricta', () => {
    expect(ALLOWED_ORIGINS).toEqual([
      'https://design.penpot.app',
      'https://oim.media',
      'https://plugins.oim.media',
      'http://localhost:5173',
      'http://localhost:5190',
    ]);
  });

  it('debe registrar el listener de onAuthStateChange en initSupabaseAuth', () => {
    let capturedCallback: any = null;
    const mockAuthListener = vi.fn((_session: any) => {});
    const mockSupabaseClient: any = {
      auth: {
        onAuthStateChange: vi.fn((cb) => {
          capturedCallback = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
      },
    };

    initSupabaseAuth(
      {
        onAuthStateChange: mockAuthListener,
      },
      { supabaseClient: mockSupabaseClient }
    );

    expect(mockSupabaseClient.auth.onAuthStateChange).toHaveBeenCalledTimes(1);

    const mockSession = { user: { id: 'usr-1', email: 'test@oim.media' } };
    capturedCallback('SIGNED_IN', mockSession);
    expect(mockAuthListener).toHaveBeenCalledWith(mockSession);
  });

  it('debe delegar el login por correo a oim.media/#/auth mediante popup seguro con Turnstile', async () => {
    const popupObj = { closed: false, focus: vi.fn() };
    const mockClient: any = {
      auth: {
        setSession: vi.fn().mockResolvedValue({ error: null }),
        onAuthStateChange: vi.fn(),
      },
    };

    initSupabaseAuth({ onAuthStateChange: vi.fn() }, { supabaseClient: mockClient });
    const openMock = vi.fn().mockReturnValue(popupObj);
    mockWindow.open = openMock;

    const onWaiting = vi.fn();
    const onComplete = vi.fn();
    signInWithOimPopup({ onWaiting, onComplete });

    expect(onWaiting).toHaveBeenCalledTimes(1);
    expect(openMock).toHaveBeenCalledWith(
      'https://oim.media/?return_to=https%3A%2F%2Foim.media%2F%23%2Fauth-callback#/auth',
      'oim-account-auth',
      expect.stringContaining('width=520,height=620')
    );

    // Un mensaje de otra fuente aunque tenga origen permitido debe rechazarse
    const otherSource = new MessageChannel().port1;
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://oim.media',
        source: otherSource,
        data: {
          type: 'SUPABASE_OAUTH_SESSION',
          session: { access_token: 'spoofed', refresh_token: 'spoofed' },
        },
      })
    );
    otherSource.close();
    expect(mockClient.auth.setSession).not.toHaveBeenCalled();

    // Un mensaje desde el popup autorizado restaura la sesión
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://oim.media',
        data: {
          type: 'SUPABASE_OAUTH_SESSION',
          session: { access_token: 'tok-oim', refresh_token: 'ref-oim' },
        },
      })
    );

    await vi.waitFor(() => {
      expect(mockClient.auth.setSession).toHaveBeenCalledWith({
        access_token: 'tok-oim',
        refresh_token: 'ref-oim',
      });
      expect(onComplete).toHaveBeenCalled();
    });
  });

  it('debe delegar signOut a supabase.auth.signOut', async () => {
    const mockClient: any = {
      auth: {
        signOut: vi.fn().mockResolvedValue({ error: null }),
        onAuthStateChange: vi.fn(),
      },
    };

    initSupabaseAuth({ onAuthStateChange: vi.fn() }, { supabaseClient: mockClient });

    const result = await signOut();
    expect(mockClient.auth.signOut).toHaveBeenCalled();
    expect(result.error).toBeNull();
  });

  it('debe obtener la sesión actual con getCurrentSession', async () => {
    const mockSession = { access_token: 'current-token', user: { email: 'cur@oim.media' } };
    const mockClient: any = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: mockSession } }),
        onAuthStateChange: vi.fn(),
      },
    };

    initSupabaseAuth({ onAuthStateChange: vi.fn() }, { supabaseClient: mockClient });

    const session = await getCurrentSession();
    expect(session).toEqual(mockSession);
  });

  it('debe iniciar flujo OAuth con skipBrowserRedirect: true y abrir ventana emergente', async () => {
    const mockClient: any = {
      auth: {
        signInWithOAuth: vi.fn().mockResolvedValue({
          data: { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=123' },
          error: null,
        }),
        setSession: vi.fn().mockResolvedValue({ error: null }),
        onAuthStateChange: vi.fn(),
      },
    };

    initSupabaseAuth({ onAuthStateChange: vi.fn() }, { supabaseClient: mockClient });

    const openMock = vi.fn().mockReturnValue({ closed: false, focus: vi.fn() });
    mockWindow.open = openMock;

    const onWaiting = vi.fn();
    const onError = vi.fn();
    const onComplete = vi.fn();

    await signInWithGoogleOAuth({ onWaiting, onError, onComplete });

    expect(mockClient.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: expect.stringMatching(/auth-callback/),
        skipBrowserRedirect: true,
      },
    });

    expect(openMock).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/v2/auth?client_id=123',
      'oim-google-auth',
      expect.stringContaining('width=520,height=620')
    );

    // Simular recepción de mensaje desde origen autorizado
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://oim.media',
        data: {
          type: 'SUPABASE_OAUTH_SESSION',
          session: {
            access_token: 'google-oauth-access-token',
            refresh_token: 'google-oauth-refresh-token',
          },
        },
      })
    );

    // Esperar a que se procese el evento asíncrono
    await vi.waitFor(() => {
      expect(mockClient.auth.setSession).toHaveBeenCalledWith({
        access_token: 'google-oauth-access-token',
        refresh_token: 'google-oauth-refresh-token',
      });
      expect(onComplete).toHaveBeenCalled();
    });
  });

  it('debe rechazar mensajes de postMessage de orígenes maliciosos no autorizados', async () => {
    const mockClient: any = {
      auth: {
        signInWithOAuth: vi.fn().mockResolvedValue({
          data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
          error: null,
        }),
        setSession: vi.fn(),
        onAuthStateChange: vi.fn(),
      },
    };

    initSupabaseAuth({ onAuthStateChange: vi.fn() }, { supabaseClient: mockClient });

    mockWindow.open = vi.fn().mockReturnValue({ closed: false, focus: vi.fn() });

    await signInWithGoogleOAuth();

    // Enviar mensaje desde origen malicioso
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://malicious-attacker.com',
        data: {
          type: 'SUPABASE_OAUTH_SESSION',
          session: {
            access_token: 'stolen-token',
            refresh_token: 'stolen-refresh',
          },
        },
      })
    );

    expect(mockClient.auth.setSession).not.toHaveBeenCalled();
  });

  describe('parseAuthUrl', () => {
    it('debe extraer access_token y refresh_token de un enlace de callback de Supabase', () => {
      const url = 'https://oim.media/#access_token=token-123&refresh_token=refresh-456&expires_in=3600&token_type=bearer';
      const parsed = parseAuthUrl(url);
      expect(parsed).toEqual({
        access_token: 'token-123',
        refresh_token: 'refresh-456',
      });
    });

    it('debe extraer tokens de un fragmento con hash router anidado', () => {
      const url = 'https://oim.media/#/auth-callback#access_token=tok-abc&refresh_token=ref-xyz';
      const parsed = parseAuthUrl(url);
      expect(parsed).toEqual({
        access_token: 'tok-abc',
        refresh_token: 'ref-xyz',
      });
    });

    it('debe retornar null si falta el token o la cadena es vacía', () => {
      expect(parseAuthUrl('')).toBeNull();
      expect(parseAuthUrl('https://oim.media/#error=unauthorized')).toBeNull();
    });
  });
});
