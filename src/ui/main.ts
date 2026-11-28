/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Session } from '@supabase/supabase-js';
import type {
  EmbeddedFont,
  EmbeddedFontDescriptor,
  OimSlot,
  PluginToUIMessage,
  UIToPluginMessage,
} from '../types';
import { MIN_FIT_FONT_PX } from '../types';
import {
  initSupabaseAuth,
  signInWithOimPopup,
  signInWithGoogleOAuth,
  signOut,
  getCurrentSession,
  ALLOWED_ORIGINS,
} from './auth';
import { packageOimBinary, translateSlotText, translateMultipleSlots } from './api';
import { compileRaw } from '@oim-media/core/v2';
import { canvasMeasure, unrotateBoxes, widenAutoWidthSlots } from './auto-width';
import { toV2FromPayload } from './v2';
import {
  buildCleanOimPayload,
  convertPxToCqw,
  extractAllLanguages,
  addLanguageToAllSlots,
  untranslatedItems,
} from './slots';
import { fetchAndEmbedFontsWithReport, type FontIssue } from './fonts';
import { detectLanguageFromTexts, getLanguageName, getAvailableLanguages } from './lang';

// Estado global de la interfaz
let currentSession: Session | null = null;
let allExtractedSlots: OimSlot[] = [];
let fontDescriptors: EmbeddedFontDescriptor[] = [];
let cachedEmbeddedFonts: EmbeddedFont[] = [];
let cachedFontIssues: FontIssue[] = [];
let fontsSynced = false;
let currentBoardId = '';
let currentOimId = '';
let currentCreatorUserId = '';
let naturalWidth = 0;
let naturalHeight = 0;
let baseImageBytes: Uint8Array | null = null;
let currentImageHash = '';
let currentBaseLang = 'en';
let activeGlobalLang = 'en';
let activeLanguages: string[] = ['en'];
let compileDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

// Referencias del DOM
const userEmailEl = document.getElementById('user-email') as HTMLSpanElement;
const btnSignOut = document.getElementById('btn-sign-out') as HTMLButtonElement;
const statusBadge = document.getElementById('status-badge') as HTMLDivElement;

const authCard = document.getElementById('auth-card') as HTMLElement;
const btnGoogleLogin = document.getElementById('btn-google-login') as HTMLButtonElement;
const btnOimLogin = document.getElementById('btn-oim-login') as HTMLButtonElement | null;

const mainContent = document.getElementById('main-content') as HTMLElement;
const selectionDot = document.getElementById('selection-dot') as HTMLDivElement;
const selectionText = document.getElementById('selection-text') as HTMLSpanElement;
const selectBaseLang = document.getElementById('select-base-lang') as HTMLSelectElement;
const btnExtract = document.getElementById('btn-extract') as HTMLButtonElement;

const slotsCard = document.getElementById('slots-card') as HTMLElement;
const slotsCount = document.getElementById('slots-count') as HTMLSpanElement;
const selectNewLang = document.getElementById('select-new-lang') as HTMLSelectElement;
const globalLangBar = document.getElementById('global-lang-bar') as HTMLDivElement;
const translateAllBox = document.getElementById('translate-all-box') as HTMLDivElement | null;
const translateAllTitle = document.getElementById('translate-all-title') as HTMLSpanElement | null;
const translateAllHint = document.getElementById('translate-all-hint') as HTMLSpanElement | null;
const btnTranslateAll = document.getElementById('btn-translate-all') as HTMLButtonElement | null;
const slotsContainer = document.getElementById('slots-container') as HTMLDivElement;

const packageCard = document.getElementById('package-card') as HTMLElement;
const selectReedit = document.getElementById('select-reedit') as HTMLSelectElement;
const reeditChoice = () => (selectReedit?.value || 'author_only') as 'public' | 'author_only' | 'sealed';
const fontWarningsBox = document.getElementById('font-warnings-box') as HTMLDivElement | null;
const fontWarningsList = document.getElementById('font-warnings-list') as HTMLUListElement | null;
const btnPackage = document.getElementById('btn-package') as HTMLButtonElement;

const detailsJson = document.getElementById('details-json') as HTMLElement;
const jsonViewer = document.getElementById('json-viewer') as HTMLTextAreaElement;

/**
 * Notifica un mensaje al script principal de Penpot mediante postMessage.
 */
function postToPlugin(message: UIToPluginMessage): void {
  if (typeof parent !== 'undefined' && parent.postMessage) {
    parent.postMessage(message, '*');
  }
}

/**
 * Muestra el banner flotante de estado / notificaciones.
 */
function showStatus(text: string, type: 'info' | 'success' | 'error' = 'info', autoHideMs = 4500): void {
  if (!statusBadge) return;
  if (statusTimer) clearTimeout(statusTimer);

  statusBadge.className = `status-badge ${type}`;
  statusBadge.style.display = 'flex';
  statusBadge.textContent = text;

  if (autoHideMs > 0 && type !== 'error') {
    statusTimer = setTimeout(() => {
      statusBadge.style.display = 'none';
    }, autoHideMs);
  }
}

/**
 * Actualiza la interfaz de usuario en función de la sesión de autenticación activa.
 * Cuando el usuario NO está autenticado, solo se muestra el formulario de inicio de sesión
 * para evitar sobrecargar la ventana reducida del plugin.
 */
function updateAuthUI(session: Session | null): void {
  currentSession = session;
  if (session && session.user) {
    const email = session.user.email || 'Usuario';
    if (userEmailEl) {
      userEmailEl.textContent = email;
      userEmailEl.title = email;
    }
    if (btnSignOut) btnSignOut.classList.remove('hidden');
    if (authCard) authCard.classList.add('hidden');
    if (mainContent) mainContent.classList.remove('hidden');
  } else {
    if (userEmailEl) {
      userEmailEl.textContent = 'Not signed in';
      userEmailEl.title = '';
    }
    if (btnSignOut) btnSignOut.classList.add('hidden');
    if (authCard) authCard.classList.remove('hidden');
    if (mainContent) mainContent.classList.add('hidden');
  }
}

/**
 * Inicializa la autenticación con Supabase.
 */
function setupAuth(): void {
  initSupabaseAuth(
    {
      onAuthStateChange: (session) => {
        updateAuthUI(session);
        if (session) {
          triggerDebouncedCompile();
        }
      },
      onError: (msg) => {
        showStatus(msg, 'error');
      },
    }
  );

  void getCurrentSession().then((s) => {
    updateAuthUI(s);
  });

  const bindPopupCallbacks = (triggerBtn: HTMLButtonElement | null, errorFallback: string) => ({
    onWaiting: () => {
      showStatus('Finish signing in in the pop-up window...', 'info', 0);
    },
    onComplete: () => {
      if (triggerBtn) triggerBtn.disabled = false;
      showStatus('Signed in successfully!', 'success');
    },
    onError: (err?: string) => {
      if (triggerBtn) triggerBtn.disabled = false;
      showStatus(err || errorFallback, 'error');
    },
  });

  // Login con Google OAuth
  btnGoogleLogin.addEventListener('click', async () => {
    btnGoogleLogin.disabled = true;
    showStatus('Starting Google sign-in...', 'info');
    await signInWithGoogleOAuth(bindPopupCallbacks(btnGoogleLogin, 'Error signing in with Google'));
  });

  // Login con correo delegado a oim.media (Cloudflare Turnstile + invite-only)
  if (btnOimLogin) {
    btnOimLogin.addEventListener('click', () => {
      btnOimLogin.disabled = true;
      showStatus('Opening secure sign-in on oim.media...', 'info');
      signInWithOimPopup(bindPopupCallbacks(btnOimLogin, 'Error signing in with OIM'));
    });
  }

  // Cerrar sesión
  btnSignOut.addEventListener('click', async () => {
    await signOut();
    updateAuthUI(null);
    showStatus('Signed out', 'info');
  });
}

/**
 * Actualiza dinámicamente las opciones del selector de idiomas a añadir,
 * excluyendo el idioma base y los que ya están activos.
 */
function updateAddLanguageDropdown(): void {
  if (!selectNewLang) return;
  const available = getAvailableLanguages(currentBaseLang, activeLanguages);

  selectNewLang.innerHTML = '';

  if (available.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.disabled = true;
    opt.selected = true;
    opt.textContent = 'All languages added';
    selectNewLang.appendChild(opt);
    selectNewLang.disabled = true;
    return;
  }

  selectNewLang.disabled = false;
  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.disabled = true;
  defaultOpt.selected = true;
  defaultOpt.textContent = '+ Add language...';
  selectNewLang.appendChild(defaultOpt);

  for (const lang of available) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = `${lang.nativeName} (${lang.code.toUpperCase()})`;
    selectNewLang.appendChild(opt);
  }
}

/**
 * Renderiza la barra de pestañas globales de idiomas.
 */
function renderGlobalLangTabs(): void {
  if (!globalLangBar) return;
  globalLangBar.innerHTML = '';

  for (const lang of activeLanguages) {
    const tab = document.createElement('button');
    tab.type = 'button';
    const isActive = lang === activeGlobalLang;
    const isBase = lang === currentBaseLang;
    tab.className = `lang-tab ${isActive ? 'active' : ''}`;

    if (isBase) {
      tab.innerHTML = `<span>${lang.toUpperCase()}</span><span class="lang-tab-tag">(Base)</span>`;
      tab.title = `Original language extracted from Penpot (${lang.toUpperCase()})`;
    } else {
      tab.innerHTML = `<span>${lang.toUpperCase()}</span>`;
      tab.title = `Translated language (${lang.toUpperCase()})`;
    }

    tab.addEventListener('click', () => {
      activeGlobalLang = lang;
      renderGlobalLangTabs();
      renderSlotsEditor();

      // Sincronizar el texto del canvas de Penpot con el idioma activo
      for (const slot of allExtractedSlots) {
        if (slot.isActive !== false && slot.content?.[lang]) {
          postToPlugin({
            type: 'update-node-text',
            nodeId: slot.id,
            text: slot.content[lang],
          });
        }
      }
    });
    globalLangBar.appendChild(tab);
  }

  updateAddLanguageDropdown();
}

/**
 * Actualiza el visor JSON con el payload sanitizado y compilado.
 */
function updateJsonViewer(customPayload?: any): void {
  if (!jsonViewer) return;
  const payloadToDisplay =
    customPayload ||
    buildCleanOimPayload(allExtractedSlots, naturalWidth, naturalHeight, {
      oimId: currentOimId,
      creatorUserId: currentCreatorUserId || currentSession?.user?.id,
      reedit: reeditChoice(),
      fonts: cachedEmbeddedFonts,
    });

  jsonViewer.value = JSON.stringify(payloadToDisplay, null, 2);
}

function formatFontIssueMessage(issue: FontIssue): string {
  switch (issue.reason) {
    case 'restricted-license':
      return `${issue.family}: restricted OS/2 license (embedding not allowed). Left out of the package.`;
    case 'preview-only-license':
      return `${issue.family}: preview-only license; OIM requires editable embedding. Left out.`;
    case 'no-subsetting-license':
      return `${issue.family}: the license forbids subsetting (no-subsetting). Left out of the package.`;
    case 'bitmap-only-license':
      return `${issue.family}: bitmap-only, not supported. Left out of the package.`;
    case 'too-large':
      return `${issue.family}: exceeds the 400 KB limit per variant. Left out of the package.`;
    default:
      return `${issue.family}: could not be downloaded (team/private font or network); the viewer will use a system fallback.`;
  }
}

function renderFontWarnings(issues: FontIssue[]): void {
  if (!fontWarningsBox || !fontWarningsList) return;
  fontWarningsList.innerHTML = '';
  if (!issues || issues.length === 0) {
    fontWarningsBox.classList.add('hidden');
    return;
  }
  for (const issue of issues) {
    const li = document.createElement('li');
    li.textContent = formatFontIssueMessage(issue);
    fontWarningsList.appendChild(li);
  }
  fontWarningsBox.classList.remove('hidden');
}

/**
 * Descarga e incrusta las fuentes detectadas en el documento Penpot,
 * actualizando los avisos de licencia o descarga en la interfaz.
 */
async function syncEmbeddedFonts(): Promise<EmbeddedFont[]> {
  if (fontsSynced) {
    renderFontWarnings(cachedFontIssues);
    return cachedEmbeddedFonts;
  }
  if (fontDescriptors.length === 0) {
    fontsSynced = true;
    cachedFontIssues = [];
    renderFontWarnings([]);
    return [];
  }

  try {
    const result = await fetchAndEmbedFontsWithReport(fontDescriptors);
    cachedEmbeddedFonts = result.fonts;
    cachedFontIssues = result.issues;
  } catch (err) {
    console.warn('[OIM] Error fetching embedded fonts:', err);
  } finally {
    fontsSynced = true;
    renderFontWarnings(cachedFontIssues);
  }
  return cachedEmbeddedFonts;
}

/**
 * Recompila la vista previa del JSON en local (sin red) con debouncing.
 */
function triggerDebouncedCompile(): void {
  updateJsonViewer();

  if (compileDebounceTimer) {
    clearTimeout(compileDebounceTimer);
  }

  compileDebounceTimer = setTimeout(async () => {
    if (allExtractedSlots.length === 0 || naturalWidth <= 0) return;

    try {
      const fonts = await syncEmbeddedFonts();
      const payload = buildCleanOimPayload(allExtractedSlots, naturalWidth, naturalHeight, {
        oimId: currentOimId,
        creatorUserId: currentCreatorUserId || currentSession?.user?.id,
        reedit: reeditChoice(),
        fonts,
      });

      updateJsonViewer(compileRaw(payload as any, { round: true }));
    } catch {
      // Retiene el payload local si la red falla
    }
  }, 400);
}

/**
 * Renderiza el listado interactivo de slots de texto.
 */
function renderSlotsEditor(): void {
  if (!slotsContainer) return;
  slotsContainer.innerHTML = '';

  if (slotsCount) {
    const activeCount = allExtractedSlots.filter((s) => s.isActive !== false).length;
    slotsCount.textContent = `${activeCount}/${allExtractedSlots.length}`;
  }

  // Actualizar visibilidad y textos del banner de traducción masiva
  if (translateAllBox) {
    if (activeGlobalLang !== currentBaseLang && allExtractedSlots.length > 0) {
      translateAllBox.classList.remove('hidden');
      if (translateAllTitle) {
        translateAllTitle.textContent = `Translate all to ${getLanguageName(activeGlobalLang)}`;
      }
      if (translateAllHint) {
        translateAllHint.textContent = `Translate all slots from ${currentBaseLang.toUpperCase()} to ${activeGlobalLang.toUpperCase()} with AI (uses 1 quota unit)`;
      }
    } else {
      translateAllBox.classList.add('hidden');
    }
  }

  for (const slot of allExtractedSlots) {
    const item = document.createElement('div');
    const isActive = slot.isActive !== false;
    item.className = `slot-item ${isActive ? '' : 'inactive'}`;

    // Cabecera del Slot
    const header = document.createElement('div');
    header.className = 'slot-item-header';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'slot-item-title';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = isActive;
    toggle.title = 'Enable / disable slot';
    toggle.addEventListener('change', () => {
      slot.isActive = toggle.checked;
      item.className = `slot-item ${slot.isActive ? '' : 'inactive'}`;
      if (slotsCount) {
        const count = allExtractedSlots.filter((s) => s.isActive !== false).length;
        slotsCount.textContent = `${count}/${allExtractedSlots.length}`;
      }
      triggerDebouncedCompile();
      persistBoardConfig();
    });

    const nameSpan = document.createElement('span');
    nameSpan.className = 'slot-name';
    nameSpan.textContent = slot.name || slot.id;
    nameSpan.title = slot.id;

    const badge = document.createElement('span');
    badge.className = 'slot-badge';
    badge.textContent = 'TXT';

    // «Translate all» skips a text marked here: brands, names, prices.
    const keep = document.createElement('label');
    keep.className = 'slot-no-translate';
    keep.title = "Translate all leaves this text as it is";
    const keepBox = document.createElement('input');
    keepBox.type = 'checkbox';
    keepBox.checked = !!slot.noTranslate;
    keepBox.addEventListener('change', () => {
      slot.noTranslate = keepBox.checked || undefined;
      persistBoardConfig();
    });
    keep.append(keepBox, "Don't translate");

    titleDiv.appendChild(toggle);
    titleDiv.appendChild(nameSpan);
    titleDiv.appendChild(badge);
    titleDiv.appendChild(keep);

    header.appendChild(titleDiv);

    // Controles específicos de texto
    const controls = document.createElement('div');
    controls.className = 'slot-controls';

    const content = slot.content || {};
    const currentText = content[activeGlobalLang] ?? '';

    const textRow = document.createElement('div');
    textRow.style.display = 'flex';
    textRow.style.flexDirection = 'column';
    textRow.style.gap = '4px';

    const textarea = document.createElement('textarea');
    textarea.value = currentText;
    textarea.placeholder = `Text for (${activeGlobalLang.toUpperCase()})...`;

    textarea.addEventListener('input', () => {
      if (!slot.content) slot.content = {};
      slot.content[activeGlobalLang] = textarea.value;

      // Enlace bidireccional en tiempo real con Penpot canvas
      postToPlugin({
        type: 'update-node-text',
        nodeId: slot.id,
        text: textarea.value,
      });

      triggerDebouncedCompile();
      persistBoardConfig();
    });

    textRow.appendChild(textarea);

    // Fila de herramientas: control de tamaño de fuente (px/cqw) y traducción automática
    const toolsRow = document.createElement('div');
    toolsRow.className = 'slot-size-row';
    toolsRow.style.justifyContent = 'space-between';

    const sizeDiv = document.createElement('div');
    sizeDiv.style.display = 'flex';
    sizeDiv.style.alignItems = 'center';
    sizeDiv.style.gap = '6px';

    const sizeLabel = document.createElement('span');
    sizeLabel.textContent = 'Size:';

    const defaultPx =
      slot.raw_px?.font_sizes_px?.[activeGlobalLang] ??
      slot.raw_px?.font_size_px ??
      16;

    const sizeInput = document.createElement('input');
    sizeInput.type = 'number';
    sizeInput.className = 'slot-size-input';
    sizeInput.min = '4';
    sizeInput.max = '500';
    sizeInput.value = String(defaultPx);

    const cqwSpan = document.createElement('span');
    cqwSpan.className = 'slot-cqw-text';
    cqwSpan.textContent = naturalWidth > 0 ? convertPxToCqw(Number(defaultPx), naturalWidth) : '';

    sizeInput.addEventListener('input', () => {
      const pxVal = parseFloat(sizeInput.value);
      if (!isNaN(pxVal) && pxVal > 0) {
        cqwSpan.textContent = setSlotFontSize(slot, activeGlobalLang, pxVal);

        const currentLangText = slot.content?.[activeGlobalLang];

        // Sincronizar con Penpot canvas sin borrar el texto cuando solo cambia el tamaño
        postToPlugin({
          type: 'update-node-text',
          nodeId: slot.id,
          ...(typeof currentLangText === 'string' ? { text: currentLangText } : {}),
          fontSize: pxVal,
        });

        triggerDebouncedCompile();
        persistBoardConfig();
      }
    });

    sizeDiv.appendChild(sizeLabel);
    sizeDiv.appendChild(sizeInput);
    sizeDiv.appendChild(cqwSpan);
    toolsRow.appendChild(sizeDiv);

    // En el idioma base, no mostramos un botón confuso de traducir a sí mismo
    if (activeGlobalLang === currentBaseLang) {
      const sourceBadge = document.createElement('span');
      sourceBadge.className = 'badge-source-lang';
      sourceBadge.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <span>Original text</span>
      `;
      sourceBadge.title = `Base text extracted directly from Penpot (${currentBaseLang.toUpperCase()})`;
      toolsRow.appendChild(sourceBadge);
    } else {
      // En idiomas destino adicionales, botón claro y direccional con icono SVG
      const btnTranslate = document.createElement('button');
      btnTranslate.type = 'button';
      btnTranslate.className = 'btn-translate-slot';
      const sparkSvg = `
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>
        </svg>
      `;
      btnTranslate.innerHTML = `${sparkSvg}<span>Translate (${currentBaseLang.toUpperCase()} → ${activeGlobalLang.toUpperCase()})</span>`;
      btnTranslate.title = `Translate this text from ${currentBaseLang.toUpperCase()} to ${activeGlobalLang.toUpperCase()} with official AI`;

      btnTranslate.addEventListener('click', async () => {
        const token = currentSession?.access_token;
        if (!token) {
          showStatus('You must sign in to use translation.', 'error');
          return;
        }

        const sourceText = slot.content?.[currentBaseLang] || Object.values(slot.content || {})[0] || '';

        if (!sourceText.trim()) {
          showStatus('There is no original text to translate.', 'error');
          return;
        }

        btnTranslate.disabled = true;
        btnTranslate.innerHTML = '<span>Translating...</span>';

        try {
          const translated = await translateSlotText(sourceText, currentBaseLang, activeGlobalLang, token);
          if (translated) {
            if (!slot.content) slot.content = {};
            slot.content[activeGlobalLang] = translated;
            textarea.value = translated;

            postToPlugin({
              type: 'update-node-text',
              nodeId: slot.id,
              text: translated,
            });

            triggerDebouncedCompile();
            persistBoardConfig();
            showStatus(`Text translated to ${getLanguageName(activeGlobalLang)}`, 'success');
          }
        } catch (err: any) {
          showStatus(err?.message || 'Translation error', 'error');
        } finally {
          btnTranslate.disabled = false;
          btnTranslate.innerHTML = `${sparkSvg}<span>Translate (${currentBaseLang.toUpperCase()} → ${activeGlobalLang.toUpperCase()})</span>`;
        }
      });

      toolsRow.appendChild(btnTranslate);
    }

    controls.appendChild(textRow);
    controls.appendChild(toolsRow);

    item.appendChild(header);
    item.appendChild(controls);
    slotsContainer.appendChild(item);
  }
}

/**
 * Guarda la configuración actual en la metadata de Penpot.
 */
/** Sets a slot's font size for one language, in px and in the cqw the payload carries; returns the cqw. */
function setSlotFontSize(slot: OimSlot, lang: string, pxVal: number): string {
  if (!slot.raw_px) {
    slot.raw_px = { x_px: 0, y_px: 0, width_px: 0, height_px: 0, align: 'left' };
  }
  if (!slot.raw_px.font_sizes_px) slot.raw_px.font_sizes_px = {};
  slot.raw_px.font_sizes_px[lang] = pxVal;

  const cqw = convertPxToCqw(pxVal, naturalWidth);
  if (!slot.style) slot.style = {};
  const styleAny = slot.style as Record<string, any>;
  if (!styleAny.fontSizes) styleAny.fontSizes = {};
  styleAny.fontSizes[lang] = cqw;
  if (lang === currentBaseLang) {
    slot.raw_px.font_size_px = pxVal;
    styleAny.fontSize = cqw;
  } else {
    if (!styleAny.fontSizeOverrides) styleAny.fontSizeOverrides = {};
    styleAny.fontSizeOverrides[lang] = cqw;
  }
  return cqw;
}

function persistBoardConfig(): void {
  postToPlugin({
    type: 'save-config',
    config: {
      oim_id: currentOimId,
      base_lang: currentBaseLang,
      slots: allExtractedSlots,
    },
  });
}

/**
 * Inicia el flujo de empaquetado OIM PNG solicitando a Penpot la imagen de fondo limpia.
 */
async function executePackaging(): Promise<void> {
  const token = currentSession?.access_token;
  if (!token) {
    showStatus('You must sign in to OIM to package.', 'error');
    if (authCard) authCard.scrollIntoView({ behavior: 'smooth' });
    return;
  }

  if (allExtractedSlots.length === 0) {
    showStatus('There are no extracted text slots to package.', 'error');
    return;
  }

  btnPackage.disabled = true;
  btnPackage.textContent = 'Preparing clean background...';
  showStatus('Preparing clean background image without text...', 'info');

  const activeSlotIds = allExtractedSlots.filter((s) => s.isActive !== false).map((s) => s.id);

  postToPlugin({
    type: 'request-package-background',
    activeSlotIds,
    boardId: currentBoardId,
  });
}

/**
 * Concluye el empaquetado una vez recibida la imagen de fondo limpia desde Penpot.
 * Incrusta las fuentes WOFF correspondientes según el estándar OIM.
 */
async function executeBackendPackaging(): Promise<void> {
  const token = currentSession?.access_token;
  if (!token || !baseImageBytes) {
    showStatus('Missing credentials or background image bytes.', 'error');
    btnPackage.disabled = false;
    btnPackage.textContent = 'Package OIM';
    return;
  }

  btnPackage.textContent = 'Embedding fonts and packaging...';
  showStatus('Embedding fonts and packaging binary on the backend...', 'info');

  try {
    // 1. Descargar e incrustar fuentes WOFF oficiales
    const fonts = await syncEmbeddedFonts();

    // 2. Construir payload limpio sanitizado
    const payload = buildCleanOimPayload(allExtractedSlots, naturalWidth, naturalHeight, {
      oimId: currentOimId,
      creatorUserId: currentCreatorUserId || currentSession?.user?.id,
      reedit: reeditChoice(),
      fonts,
    });

    // An auto-width text gets the box of its widest language, as Penpot grows it.
    widenAutoWidthSlots((payload as any).slots_raw, currentBaseLang, await canvasMeasure(fonts));
    unrotateBoxes((payload as any).slots_raw);

    // 3. The player paints 2.0 only: build the 2.0 document here, with the embedded fonts, and sign it.
    const signedMetadata = toV2FromPayload(payload as any, fonts);

    // 4. Inyectar chunk tEXt y firmar en el backend oficial
    const effectiveFileName = currentOimId ? `${currentOimId}.png` : 'oim_export.png';
    const { blob, downloadFileName } = await packageOimBinary(
      baseImageBytes,
      signedMetadata,
      token,
      effectiveFileName
    );

    // 5. Descargar el archivo binario generado
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = downloadFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);

    if (cachedFontIssues.length > 0) {
      showStatus(
        `OIM packaged with ${cachedFontIssues.length} font warning(s) (${fonts.length} embedded). Downloaded as ${downloadFileName}`,
        'info',
        7000
      );
    } else {
      showStatus(`OIM with embedded fonts packaged successfully! Downloaded as ${downloadFileName}`, 'success', 6000);
    }
  } catch (err: any) {
    showStatus(`Packaging error: ${err?.message || String(err)}`, 'error', 7000);
  } finally {
    btnPackage.disabled = false;
    btnPackage.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
      </svg>
      <span>Package OIM</span>
    `;
  }
}

/**
 * Escucha y despacha mensajes recibidos desde Penpot.
 */
function setupPenpotMessageBus(): void {
  window.addEventListener('message', async (event: MessageEvent) => {
    // Validación de fuente y origen defensiva contra ataques entre ventanas/iframes
    if (typeof parent !== 'undefined' && window !== parent && event.source !== parent) return;
    if (event.origin && event.origin !== 'null' && event.origin !== window.location.origin) {
      if (!ALLOWED_ORIGINS.includes(event.origin)) return;
    }

    const msg = event.data as PluginToUIMessage;
    if (!msg || typeof msg !== 'object' || !msg.type) return;

    if (msg.type === 'selection-changed') {
      const count = msg.count;
      if (count > 0) {
        if (selectionDot) selectionDot.className = 'dot active';
        if (selectionText) {
          selectionText.textContent = `${count} element${count > 1 ? 's' : ''} selected`;
        }
        if (btnExtract) btnExtract.disabled = false;

        // Auto-detectar idioma del diseño a partir de los textos de muestra en Penpot
        if (msg.sampleTexts && msg.sampleTexts.length > 0 && allExtractedSlots.length === 0) {
          const detected = detectLanguageFromTexts(msg.sampleTexts);
          if (selectBaseLang) {
            selectBaseLang.value = detected;
          }
          currentBaseLang = detected;
          updateAddLanguageDropdown();
        }
      } else {
        if (selectionDot) selectionDot.className = 'dot';
        if (selectionText) {
          selectionText.textContent = 'No element selected';
        }
        if (btnExtract && allExtractedSlots.length === 0) {
          btnExtract.disabled = true;
        }
      }
    } else if (msg.type === 'nodes-hidden-confirm') {
      setTimeout(() => {
        postToPlugin({ type: 'nodes-hidden-confirm-reply' });
      }, 1000);
    } else if (msg.type === 'package-hidden-confirm') {
      setTimeout(() => {
        postToPlugin({ type: 'package-hidden-confirm-reply' });
      }, 1000);
    } else if (msg.type === 'package-background-ready') {
      baseImageBytes = msg.image_bytes;
      if (msg.image_hash) currentImageHash = msg.image_hash;
      void executeBackendPackaging();
    } else if (msg.type === 'export-ready') {
      currentBoardId = msg.board_id;
      currentOimId = msg.oim_id;
      naturalWidth = msg.natural_width;
      naturalHeight = msg.natural_height;
      allExtractedSlots = msg.slots || [];
      baseImageBytes = msg.image_bytes;
      currentImageHash = msg.image_hash;
      currentCreatorUserId = msg.creator_user_id || '';
      fontDescriptors = msg.font_descriptors || [];
      cachedEmbeddedFonts = []; // Resetear caché para regenerar con las nuevas fuentes
      cachedFontIssues = [];
      fontsSynced = false;
      renderFontWarnings([]);

      const baseLang = selectBaseLang ? selectBaseLang.value : 'en';
      currentBaseLang = baseLang;
      activeLanguages = extractAllLanguages(allExtractedSlots);
      if (activeLanguages.length === 0) {
        activeLanguages = [baseLang];
      }
      activeGlobalLang = baseLang;

      // Mostrar tarjetas del editor
      if (slotsCard) slotsCard.classList.remove('hidden');
      if (packageCard) packageCard.classList.remove('hidden');
      if (detailsJson) detailsJson.classList.remove('hidden');

      renderGlobalLangTabs();
      renderSlotsEditor();
      triggerDebouncedCompile();
      persistBoardConfig();

      btnExtract.disabled = false;
      showStatus(`${allExtractedSlots.length} text slots extracted!`, 'success');
    } else if (msg.type === 'slots-fitted') {
      // Languages longer than the base shrink to its box: the .oim cannot move their neighbours.
      let changed = false;
      const overflow: string[] = [];
      for (const fit of msg.fits) {
        const slot = allExtractedSlots.find((s) => s.id === fit.nodeId);
        if (!slot) continue;
        for (const [lang, px] of Object.entries(fit.sizes)) {
          if (slot.raw_px?.font_sizes_px?.[lang] === px) continue;
          setSlotFontSize(slot, lang, px);
          changed = true;
        }
        for (const lang of fit.overflow) overflow.push(`${slot.name || slot.id} (${lang.toUpperCase()})`);
      }
      if (changed) {
        renderSlotsEditor();
        triggerDebouncedCompile();
        persistBoardConfig();
      }
      if (overflow.length > 0) {
        showStatus(`Won't fit even at ${MIN_FIT_FONT_PX}px: ${overflow.join(', ')}. Shorten the text or enlarge the box.`, 'error');
      }
    } else if (msg.type === 'export-error') {
      showStatus(msg.message, 'error');
      if (btnExtract) btnExtract.disabled = false;
      if (btnPackage) {
        btnPackage.disabled = false;
        btnPackage.textContent = 'Package OIM';
      }
    }
  });

  // Notificar al plugin que la UI está lista
  postToPlugin({ type: 'ui-ready' });
}

/**
 * Inicializa todos los eventos y módulos de la interfaz.
 */
function init(): void {
  setupAuth();
  setupPenpotMessageBus();

  // Selector de idioma base
  if (selectBaseLang) {
    selectBaseLang.addEventListener('change', () => {
      currentBaseLang = selectBaseLang.value || 'es';
      updateAddLanguageDropdown();
    });
  }

  // Botón Extraer Geometría
  btnExtract.addEventListener('click', () => {
    btnExtract.disabled = true;
    showStatus('Extracting text layers from Penpot...', 'info');
    postToPlugin({
      type: 'request-export',
      baseLang: selectBaseLang.value || 'es',
    });
  });

  // Selector para añadir un nuevo idioma
  if (selectNewLang) {
    selectNewLang.addEventListener('change', () => {
      const code = selectNewLang.value;
      if (code && code.trim()) {
        const normalized = code.trim().toLowerCase();
        if (!activeLanguages.includes(normalized)) {
          addLanguageToAllSlots(allExtractedSlots, normalized, naturalWidth);
          activeLanguages = extractAllLanguages(allExtractedSlots);
        }
        activeGlobalLang = normalized;
        renderGlobalLangTabs();
        renderSlotsEditor();
        triggerDebouncedCompile();
        persistBoardConfig();
        showStatus(`Language "${getLanguageName(normalized)}" active`, 'success');
      }
      selectNewLang.value = '';
    });
  }

  // Botón para traducir todo con IA (1 consumo de cuota)
  if (btnTranslateAll) {
    btnTranslateAll.addEventListener('click', async () => {
      const token = currentSession?.access_token;
      if (!token) {
        showStatus('You must sign in to translate with AI.', 'error');
        return;
      }

      const activeSlots = allExtractedSlots.filter((s) => s.isActive !== false && !s.noTranslate);
      if (activeSlots.length === 0) {
        showStatus('There are no active slots to translate.', 'info');
        return;
      }

      const items = untranslatedItems(activeSlots, currentBaseLang, activeGlobalLang);

      if (items.length === 0) {
        showStatus(`Every text already has its own ${getLanguageName(activeGlobalLang)} translation.`, 'info');
        return;
      }

      btnTranslateAll.disabled = true;
      const originalHtml = btnTranslateAll.innerHTML;
      btnTranslateAll.innerHTML = `<span>Translating...</span>`;
      showStatus(`Translating ${items.length} slots with AI (${currentBaseLang.toUpperCase()} → ${activeGlobalLang.toUpperCase()})...`, 'info', 0);

      try {
        const { translated: translatedMap, failed } = await translateMultipleSlots(
          items,
          currentBaseLang,
          activeGlobalLang,
          token
        );

        for (const slot of allExtractedSlots) {
          const trans = translatedMap.get(slot.id);
          if (trans) {
            if (!slot.content) slot.content = {};
            slot.content[activeGlobalLang] = trans;
            // Sincronizar Penpot canvas
            postToPlugin({
              type: 'update-node-text',
              nodeId: slot.id,
              text: trans,
            });
          }
        }

        renderSlotsEditor();
        triggerDebouncedCompile();
        persistBoardConfig();
        if (failed.length) {
          const nameOf = (id: string) => allExtractedSlots.find((s) => s.id === id)?.name || id;
          showStatus(
            `${translatedMap.size} translated to ${getLanguageName(activeGlobalLang)}. Not translated: ` +
              failed.map((f) => `${nameOf(f.id)} (${f.reason})`).join('; '),
            'error',
            0
          );
        } else {
          showStatus(`${translatedMap.size} slots translated to ${getLanguageName(activeGlobalLang)}!`, 'success');
        }
      } catch (err: any) {
        showStatus(`Translation error: ${err?.message || String(err)}`, 'error');
      } finally {
        btnTranslateAll.disabled = false;
        btnTranslateAll.innerHTML = originalHtml;
      }
    });
  }

  // Parámetros de empaquetado
  if (selectReedit) {
    selectReedit.addEventListener('change', () => {
      triggerDebouncedCompile();
    });
  }

  // Botón Empaquetar
  btnPackage.addEventListener('click', () => {
    void executePackaging();
  });

  // Inicializar opciones de idiomas a añadir
  updateAddLanguageDropdown();
}

// Arrancar cuando el DOM esté listo
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
