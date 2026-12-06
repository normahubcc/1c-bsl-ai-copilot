/**
 * Codex-style unauthorized start screen styled with the /resell (BootScreen.tsx)
 * living ASCII glyph background and extruded 3D ASCII NormaHub logo.
 */
import {
    NH_LOGO_COLS,
    NH_LOGO_GLYPH_RAMP,
    NH_LOGO_ROWS_COUNT,
    NH_LOGO_SEMANTIC_ROWS,
} from '../model/asciiLogo3d';

export const authSplashStyles = `
        body.auth-splash-active > :not(#authSplash):not(#toast) {
            display: none !important;
        }
        body.auth-splash-active {
            padding: 0 !important;
            --bg-main: #09090d;
            background: #09090d;
        }
        body.auth-splash-active.theme-warm-sand {
            --bg-main: #F8F7FA;
            background: #F8F7FA;
        }
        .auth-splash {
            position: relative;
            isolation: isolate;
            min-height: 100%;
            width: 100%;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
            padding: 12px 16px 14px;
            background: var(--bg-main);
            color: var(--text-main);
            overflow-y: auto;
            overflow-x: clip;
        }
        .auth-splash-bg-canvas {
            position: fixed;
            inset: 0;
            width: 100%;
            height: 100%;
            z-index: 0;
            pointer-events: none;
            display: block;
        }
        .auth-splash-center,
        .auth-splash-dock,
        .auth-splash-footer {
            position: relative;
            z-index: 1;
        }

        .auth-splash-center {
            flex: 1 1 auto;
            width: 100%;
            max-width: 340px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: clamp(4px, 5vh, 44px) 0 10px;
            box-sizing: border-box;
        }
        .nh-ascii-stage {
            width: 100%;
            max-width: 300px;
            display: flex;
            flex-direction: column;
            align-items: center;
            margin: 0 auto;
            padding: 12px 16px;
            border-radius: 26px;
            background: rgba(9, 9, 13, 0.86);
            box-shadow: 0 0 46px 28px rgba(9, 9, 13, 0.86);
            box-sizing: border-box;
        }
        body.theme-warm-sand .nh-ascii-stage {
            background: radial-gradient(ellipse at center, rgba(248, 247, 250, 0.94) 48%, rgba(248, 247, 250, 0) 100%);
            box-shadow: none;
        }
        .nh-ascii-logo-canvas {
            width: min(212px, 100%);
            height: 184px;
            display: block;
            margin: 0 auto;
            cursor: grab;
            touch-action: none;
            user-select: none;
        }
        .nh-ascii-logo-canvas.is-dragging {
            cursor: grabbing;
        }
        .nh-ascii-wordmark {
            margin: 2px 0 0;
            padding: 0;
            border: 0;
            background: transparent !important;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: clamp(7px, 2.8vw, 9.5px);
            line-height: 1.15;
            font-weight: 700;
            color: #DFC9F7;
            text-align: center;
            white-space: pre;
            overflow: visible;
            user-select: none;
            text-shadow: 0 0 14px rgba(168, 85, 247, 0.38);
        }
        body.theme-warm-sand .nh-ascii-wordmark {
            color: #4C1D95;
            text-shadow: none;
        }
        .nh-ascii-tag {
            margin-top: 6px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 9.5px;
            font-weight: 600;
            letter-spacing: 0.22em;
            color: #9374b1;
            user-select: none;
        }
        body.theme-warm-sand .nh-ascii-tag {
            color: #6d28d9;
        }

        .auth-splash-dock {
            width: 100%;
            max-width: 336px;
            margin-top: auto;
            flex-shrink: 0;
            padding: 12px 10px 4px;
            border-radius: 18px;
            background: rgba(9, 9, 13, 0.90);
            box-shadow: 0 0 36px 20px rgba(9, 9, 13, 0.90);
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            box-sizing: border-box;
        }
        body.theme-warm-sand .auth-splash-dock {
            background: rgba(248, 247, 250, 0.94);
            box-shadow: 0 0 36px 20px rgba(248, 247, 250, 0.94);
        }

        .auth-splash-actions {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
        }
        .auth-splash-primary-btn {
            width: 100%;
            min-height: 40px;
            padding: 9px 14px;
            margin-top: 0;
            border: none;
            border-radius: 10px;
            background-color: var(--btn-primary);
            background-image: none;
            color: #FFFFFF;
            font-family: inherit;
            font-size: 13px;
            font-weight: 600;
            letter-spacing: -0.01em;
            line-height: 1.25;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            cursor: pointer;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 1px 2px rgba(0, 0, 0, 0.45), 0 8px 20px -6px rgba(124, 58, 237, 0.48);
            transition: transform 120ms ease, box-shadow 160ms ease, background-color 140ms ease;
        }
        .auth-splash-primary-btn:hover {
            background-color: #6D28D9;
            background-image: none;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.20), 0 2px 4px rgba(0, 0, 0, 0.48), 0 10px 26px -6px rgba(124, 58, 237, 0.62);
        }
        .auth-splash-primary-btn:active {
            transform: translateY(1px) scale(0.992);
            box-shadow: inset 0 2px 4px rgba(15, 6, 36, 0.35), 0 4px 12px -4px rgba(124, 58, 237, 0.42);
        }
        .auth-splash-primary-btn:focus-visible {
            outline: 2px solid #C4B5FD;
            outline-offset: 2px;
        }
        body.theme-warm-sand .auth-splash-primary-btn {
            background-color: #6D28D9;
            background-image: none;
            border: none;
            color: #FFFFFF;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 1px 2px rgba(31, 27, 41, 0.18), 0 8px 18px -6px rgba(109, 40, 217, 0.36);
        }
        body.theme-warm-sand .auth-splash-primary-btn:hover {
            background-color: #5B21B6;
            background-image: none;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.20), 0 2px 4px rgba(31, 27, 41, 0.20), 0 10px 22px -6px rgba(91, 33, 182, 0.46);
        }
        .auth-splash-primary-btn svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
        .auth-splash-primary-btn .auth-btn-lead {
            opacity: 0.9;
        }
        .auth-splash-primary-btn .auth-btn-arrow {
            transition: transform 150ms ease;
        }
        .auth-splash-primary-btn:hover .auth-btn-arrow {
            transform: translate(1.5px, -1.5px);
        }
        .auth-splash-status {
            width: 100%;
            box-sizing: border-box;
            padding: 8px 11px;
            border-radius: 10px;
            border: 1px solid rgba(167, 139, 250, 0.22);
            background: rgba(20, 16, 32, 0.88);
            color: var(--text-secondary);
            font-size: 11px;
            line-height: 1.45;
            text-align: left;
            display: flex;
            align-items: flex-start;
            gap: 8px;
        }
        .auth-splash-status::before {
            content: '';
            width: 6px;
            height: 6px;
            margin-top: 5px;
            border-radius: 999px;
            background: #A855F7;
            box-shadow: 0 0 8px rgba(168, 85, 247, 0.8);
            flex-shrink: 0;
        }
        body.theme-warm-sand .auth-splash-status {
            border-color: #DDD4EE;
            background: rgba(255, 255, 255, 0.94);
        }
        .auth-provider-card {
            width: 100%;
            box-sizing: border-box;
            border-radius: var(--radius-lg);
            background: var(--bg-card);
            border: 1px solid var(--border-color);
            box-shadow: var(--card-shadow);
            overflow: hidden;
        }
        .auth-splash-secondary-btn {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            width: 100%;
            min-height: 36px;
            margin: 0;
            padding: 8px 12px;
            border-radius: 0;
            background: transparent;
            border: none;
            box-shadow: none;
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 500;
            text-align: left;
            color: var(--text-secondary);
            cursor: pointer;
            transition: none;
        }
        .auth-splash-secondary-btn:hover,
        .auth-splash-secondary-btn:focus-visible,
        .auth-splash-secondary-btn[aria-expanded="true"] {
            background: var(--bg-card-subtle);
            color: var(--text-main);
            box-shadow: none;
        }
        .auth-toggle-lead {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
        }
        .auth-btn-lead-icon {
            width: 13px;
            height: 13px;
            color: var(--text-muted);
            flex-shrink: 0;
        }
        .auth-btn-chevron {
            width: 12px;
            height: 12px;
            color: var(--text-muted);
            flex-shrink: 0;
            transition: transform 150ms ease;
        }
        .auth-splash-secondary-btn[aria-expanded="true"] .auth-btn-chevron {
            transform: rotate(90deg);
            color: var(--text-main);
        }
        .auth-manual-box {
            width: 100%;
            box-sizing: border-box;
            margin-top: 0;
            padding: 10px;
            border-top: 1px solid var(--border-light);
            background: transparent;
            display: flex;
            flex-direction: column;
            gap: 8px;
            text-align: left;
        }
        .auth-provider-pills {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
        }
        button.auth-provider-pill {
            width: auto !important;
            min-height: 24px;
            padding: 2px 8px;
            margin: 0;
            border-radius: var(--radius-sm);
            border: 1px solid var(--border-color);
            background: var(--btn-sec);
            color: var(--text-secondary);
            box-shadow: none;
            font-family: inherit;
            font-size: 10.5px;
            font-weight: 500;
            line-height: 1.3;
            cursor: pointer;
            transition: none;
        }
        button.auth-provider-pill:hover {
            background: var(--btn-sec-hover);
            color: var(--text-main);
        }
        button.auth-provider-pill.is-active {
            background: color-mix(in srgb, var(--accent-badge) 15%, transparent);
            border-color: color-mix(in srgb, var(--accent-badge) 34%, var(--border-color));
            color: var(--accent-text);
        }
        .auth-provider-meta {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 4px 8px;
            padding: 0 2px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 10px;
            line-height: 1.35;
            color: var(--text-muted);
        }
        .auth-key-row {
            display: flex;
            align-items: center;
            gap: 6px;
            width: 100%;
        }
        .auth-key-shell {
            flex: 1 1 0;
            min-width: 0;
            box-sizing: border-box;
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 1px 4px 1px 9px;
            border-radius: var(--radius-md);
            background: var(--btn-sec);
            border: 1px solid var(--border-color);
            box-shadow: none;
            transition: border-color 140ms ease, box-shadow 140ms ease;
        }
        .auth-key-shell:focus-within {
            border-color: var(--border-focus);
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--border-focus) 18%, transparent);
        }
        .auth-key-shell input.auth-splash-input {
            flex: 1 1 60px;
            width: auto;
            min-width: 0;
            min-height: 32px;
            height: 32px;
            margin: 0 !important;
            padding: 0 2px !important;
            border: none !important;
            border-radius: 0 !important;
            background: transparent !important;
            box-shadow: none !important;
            color: var(--text-main);
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 11px;
            letter-spacing: 0.015em;
        }
        .auth-key-shell input.auth-splash-input::placeholder {
            font-family: inherit;
            font-size: 11.5px;
            letter-spacing: 0;
            color: var(--text-muted);
            opacity: 1;
        }
        .auth-key-shell input.auth-splash-input:focus {
            outline: none;
            box-shadow: none !important;
        }
        .auth-key-eye-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 28px !important;
            min-width: 28px;
            min-height: 28px;
            height: 28px;
            margin: 0;
            padding: 0;
            border: none;
            border-radius: 7px;
            background: transparent;
            box-shadow: none;
            color: var(--text-muted);
            cursor: pointer;
            flex-shrink: 0;
            transition: none;
        }
        .auth-key-eye-btn:hover {
            background: var(--btn-sec-hover);
            color: var(--text-main);
            box-shadow: none;
        }
        .auth-key-eye-btn svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
        .auth-key-submit-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: auto !important;
            min-height: 32px;
            height: 32px;
            margin: 0;
            padding: 0 11px;
            border-radius: 7px;
            flex-shrink: 0;
            white-space: nowrap;
            background-color: var(--btn-ink);
            background-image: none;
            color: var(--btn-ink-text);
            border: none;
            box-shadow: none;
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            transition: none;
        }
        .auth-key-submit-btn:hover {
            background-color: var(--btn-ink-hover);
            background-image: none;
            box-shadow: none;
            color: var(--btn-ink-text);
        }
        .auth-splash-error {
            padding: 2px 4px 0;
            font-size: 11px;
            line-height: 1.4;
            color: #FCA5A5;
        }
        body.theme-warm-sand .auth-splash-error {
            color: #B91C1C;
        }
        .auth-splash-suggest {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            padding: 6px 4px 0;
        }
        .auth-splash-suggest-btn {
            min-height: 28px;
            padding: 4px 10px;
            border-radius: 7px;
            border: 1px solid rgba(167, 139, 250, 0.42);
            background: rgba(124, 58, 237, 0.16);
            color: #EDE9FE;
            font-family: inherit;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
        }
        .auth-splash-suggest-btn:hover {
            background: rgba(124, 58, 237, 0.28);
        }
        body.theme-warm-sand .auth-splash-suggest-btn {
            border-color: rgba(109, 40, 217, 0.35);
            background: rgba(109, 40, 217, 0.10);
            color: #4C1D95;
        }
        .auth-splash-footer {
            width: 100%;
            margin-top: 4px;
            padding-top: 2px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 4px;
            text-align: center;
            flex-shrink: 0;
        }
        .auth-splash-guest-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            margin: 0 auto;
            width: auto !important;
            max-width: 100%;
            min-height: 26px;
            background: rgba(9, 9, 13, 0.88);
            box-shadow: none;
            border: none;
            border-radius: 999px;
            padding: 4px 10px;
            font-family: inherit;
            font-size: 11px;
            font-weight: 500;
            line-height: 1.35;
            white-space: normal;
            text-align: center;
            color: #9696A3;
            cursor: pointer;
            transition: none;
        }
        body.theme-warm-sand .auth-splash-guest-btn {
            background: rgba(248, 247, 250, 0.94);
            box-shadow: none;
            color: #52525E;
        }
        .auth-splash-guest-btn:hover,
        .auth-splash-guest-btn:focus-visible {
            background: rgba(9, 9, 13, 0.92);
            box-shadow: none;
            color: var(--text-secondary);
            text-decoration: underline;
            text-underline-offset: 3px;
        }
        body.theme-warm-sand .auth-splash-guest-btn:hover,
        body.theme-warm-sand .auth-splash-guest-btn:focus-visible {
            background: rgba(248, 247, 250, 0.96);
            box-shadow: none;
            color: var(--text-secondary);
        }

        @media (max-width: 310px) {
            .auth-key-row {
                flex-direction: column;
                align-items: stretch;
                gap: 6px;
            }
            .auth-key-shell {
                width: 100%;
            }
            .auth-key-submit-btn {
                width: 100% !important;
                min-height: 32px;
            }
        }

        @media (max-width: 260px) {
            .auth-splash {
                padding: 8px 10px 12px;
            }
            .auth-splash-center {
                padding: 4px 0 6px;
            }
            .nh-ascii-stage {
                padding: 8px 6px;
            }
            .nh-ascii-logo-canvas {
                width: min(172px, 100%);
                height: 150px;
            }
            .nh-ascii-tag {
                letter-spacing: 0.14em;
            }
            .auth-splash-dock {
                padding: 10px 8px 4px;
            }
            .auth-splash-secondary-btn {
                padding: 8px 9px;
                font-size: 12px;
            }
        }

        .auth-splash.is-hidden,
        .auth-manual-box.is-hidden,
        .auth-splash-status.is-hidden,
        .auth-splash-error.is-hidden,
        .auth-splash-suggest.is-hidden,
        button.auth-key-eye-btn svg.is-hidden {
            display: none;
        }
`;

export function authSplashMarkup(_normahubLogoUri: string, initialHasKey: boolean): string {
    const asciiWordmark = [
        ' _  _  ___  ___  __  __   _   ',
        '| \\| |/ _ \\| _ \\|  \\/  | /_\\  ',
        '| .` | (_) |   /| |\\/| |/ _ \\ ',
        '|_|\\_|\\___/|_|_\\|_|  |_/_/ \\_\\',
    ].join('\n');

    return `    <!-- Начальная заставка (Auth Splash) в стиле /resell терминальной матрицы и 3D ASCII NormaHub -->
    <section id="authSplash" class="auth-splash${initialHasKey ? ' is-hidden' : ''}" role="region" aria-label="1C BSL AI Copilot" aria-hidden="${initialHasKey ? 'true' : 'false'}">
        <canvas id="authSplashBgCanvas" class="auth-splash-bg-canvas" aria-hidden="true"></canvas>

        <div class="auth-splash-center">
            <div class="nh-ascii-stage" id="nhAsciiStage" aria-hidden="true">
                <canvas id="nhAsciiLogoCanvas" class="nh-ascii-logo-canvas" width="212" height="184" aria-hidden="true"></canvas>
                <pre class="nh-ascii-wordmark" aria-hidden="true" data-i18n-preserve>${asciiWordmark}</pre>
                <div class="nh-ascii-tag" data-i18n-preserve>[1C · COPILOT]</div>
            </div>
        </div>

        <div class="auth-splash-dock">
            <div class="auth-splash-actions">
                <button id="authSignInBtn" class="auth-splash-primary-btn" type="button">
                    <span data-i18n="Войти через NormaHub">Войти через NormaHub</span>
                    <svg class="auth-btn-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M6.2 3.8H3.8v8.4h8.4V9.8M9.2 2.8h4v4M13 3 7.5 8.5"/>
                    </svg>
                </button>

                <div id="authSplashStatus" class="auth-splash-status is-hidden" role="status" aria-live="polite"></div>

                <div class="auth-provider-card">
                    <button id="authToggleKeyBtn" class="auth-splash-secondary-btn" type="button" aria-expanded="false" aria-controls="authManualKeyBox">
                        <span class="auth-toggle-lead">
                            <svg class="auth-btn-lead-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <circle cx="5.4" cy="8" r="2.8"/>
                                <path d="M8.2 8h5.3M11.4 8v2.1M13.5 8v1.6"/>
                            </svg>
                            <span id="authToggleKeyBtnLabel" data-i18n="API-ключ или свой провайдер">API-ключ или свой провайдер</span>
                        </span>
                        <svg class="auth-btn-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M6.25 4.25 10 8l-3.75 3.75"/>
                        </svg>
                    </button>

                    <div id="authManualKeyBox" class="auth-manual-box is-hidden">
                        <div class="auth-provider-pills" id="authSplashProviderPills">
                            <button type="button" class="auth-provider-pill is-active" data-splash-provider="normahub" data-i18n-preserve>NormaHub</button>
                            <button type="button" class="auth-provider-pill" data-splash-provider="openai" data-i18n-preserve>OpenAI</button>
                            <button type="button" class="auth-provider-pill" data-splash-provider="gemini" data-i18n-preserve>Gemini</button>
                            <button type="button" class="auth-provider-pill" data-splash-provider="deepseek" data-i18n-preserve>DeepSeek</button>
                            <button type="button" class="auth-provider-pill" data-splash-provider="ollama" data-i18n-preserve>Ollama</button>
                            <button id="authOtherProviderBtn" type="button" class="auth-provider-pill"><span data-i18n="Свой OpenAI API">Свой OpenAI API</span></button>
                        </div>
                        <div class="auth-provider-meta">
                            <span id="authSplashHostHint">Шлюз: api.normahub.cc</span>
                            <span id="authSplashAuthMode" data-i18n-preserve>OAuth + Key</span>
                        </div>
                        <div class="auth-key-row">
                            <div class="auth-key-shell">
                                <label class="sr-only" for="authSplashKeyInput"><span data-i18n="API-ключ NormaHub">API-ключ NormaHub</span></label>
                                <input id="authSplashKeyInput" type="password" class="auth-splash-input" autocomplete="off" spellcheck="false" placeholder="Вставьте ключ nr_hub_…" data-i18n-placeholder="Вставьте ключ nr_hub_…" aria-label="API-ключ NormaHub" data-i18n-aria-label="API-ключ NormaHub">
                                <button id="authSplashEyeBtn" class="auth-key-eye-btn" type="button" aria-label="Показать API-ключ" title="Показать API-ключ" data-i18n-aria-label="Показать API-ключ" data-i18n-title="Показать API-ключ">
                                    <svg class="eye-open" aria-hidden="true"><use href="#i-eye"/></svg>
                                    <svg class="eye-closed is-hidden" aria-hidden="true"><use href="#i-eye-off"/></svg>
                                </button>
                            </div>
                            <button id="authSplashSaveBtn" class="auth-key-submit-btn" type="button">
                                <span data-i18n="Подключить">Подключить</span>
                            </button>
                        </div>
                        <div id="authSplashKeyError" class="auth-splash-error is-hidden" role="alert"></div>
                        <div id="authSplashSuggestRow" class="auth-splash-suggest is-hidden"></div>
                    </div>
                </div>
            </div>

            <div class="auth-splash-footer">
                <button id="authContinueGuestBtn" class="auth-splash-guest-btn" type="button">
                    <span data-i18n="Продолжить автономно (БСП 3.1, ИТС, шаблоны)">Продолжить автономно (БСП 3.1, ИТС, шаблоны)</span>
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.25 4.25 10 8l-3.75 3.75"/></svg>
                </button>
            </div>
        </div>
    </section>`;
}

export function authSplashScript(initialHasKey: boolean): string {
    return `
        // Auth Splash state + /resell BootScreen living ASCII field & painter-sorted 3D ASCII Norma logo
        const NH_ASCII_GLYPHS = '01.:+*#%/@<>[]{}=~^';
        const NH_LOGO_COLS = ${NH_LOGO_COLS};
        const NH_LOGO_ROWS_COUNT = ${NH_LOGO_ROWS_COUNT};
        const NH_LOGO_RAMP = ${JSON.stringify(NH_LOGO_GLYPH_RAMP)};
        const NH_LOGO_ROWS = ${JSON.stringify(NH_LOGO_SEMANTIC_ROWS)};
        const NH_BASE_CELL_W = 5.4;
        const NH_BASE_CELL_H = 8.8;

        function nhIsFrameCode(code) {
            return code !== undefined && code >= '1' && code <= '9';
        }

        function nhComputeFrameNormal(rows, x, y) {
            const isEdge = !nhIsFrameCode(rows[y]?.[x - 1])
                || !nhIsFrameCode(rows[y]?.[x + 1])
                || !nhIsFrameCode(rows[y - 1]?.[x])
                || !nhIsFrameCode(rows[y + 1]?.[x]);
            if (!isEdge) return { isEdge: false, nx: 0, ny: 0 };

            let sx = 0;
            let sy = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    if (!nhIsFrameCode(rows[y + dy]?.[x + dx])) {
                        const dist = Math.hypot(dx, dy);
                        sx += dx / dist;
                        sy += dy / dist;
                    }
                }
            }
            const len = Math.hypot(sx, sy);
            return len < 1e-6 ? { isEdge: true, nx: 0, ny: -1 } : { isEdge: true, nx: sx / len, ny: sy / len };
        }

        const NH_LOGO_CELLS = [];
        for (let y = 0; y < NH_LOGO_ROWS.length; y++) {
            const row = NH_LOGO_ROWS[y];
            for (let x = 0; x < row.length; x++) {
                const code = row[x];
                if (!code || code === '0' || code === ' ') continue;
                const u = NH_LOGO_COLS > 1 ? x / (NH_LOGO_COLS - 1) : 0.5;
                const v = NH_LOGO_ROWS_COUNT > 1 ? y / (NH_LOGO_ROWS_COUNT - 1) : 0.5;
                if (code === '.') {
                    NH_LOGO_CELLS.push({ x, y, u, v, br: 0.16, kind: 'cavity', ch: '.', isEdge: false, nx: 0, ny: 0 });
                } else if (code === 'p' || code === 'P') {
                    const bright = code === 'P';
                    const pCh = y === 13 && x >= 9 ? '=' : '>';
                    NH_LOGO_CELLS.push({ x, y, u, v, br: bright ? 0.95 : 0.72, kind: 'prompt', ch: pCh, isEdge: true, nx: 0, ny: 0 });
                } else if (nhIsFrameCode(code)) {
                    const br = Number(code) / 9;
                    const ch = br >= 0.60 ? '@' : '#';
                    const norm = nhComputeFrameNormal(NH_LOGO_ROWS, x, y);
                    NH_LOGO_CELLS.push({ x, y, u, v, br, kind: 'frame', ch, isEdge: norm.isEdge, nx: norm.nx, ny: norm.ny });
                }
            }
        }

        const NH_VOXELS = [];
        (function buildNormahubVoxels() {
            const halfCols = (NH_LOGO_COLS - 1) * 0.5;
            const halfRows = (NH_LOGO_ROWS_COUNT - 1) * 0.5;
            const wallZs = [-12.5, -7.5, -2.5];

            for (let i = 0; i < NH_LOGO_CELLS.length; i++) {
                const cell = NH_LOGO_CELLS[i];
                const lx = (cell.x - halfCols) * NH_BASE_CELL_W;
                const ly = (cell.y - halfRows) * NH_BASE_CELL_H;

                if (cell.kind === 'frame') {
                    NH_VOXELS.push({ lx, ly, lz: -15.5, layer: 0, kind: 'frame', cell, ch: cell.ch, depthT: 0, nx: 0, ny: 0 });
                    NH_VOXELS.push({ lx, ly, lz: -15.4, layer: 0, kind: 'backMask', cell, ch: '', depthT: 0, nx: 0, ny: 0 });
                    if (cell.isEdge) {
                        for (let wi = 0; wi < wallZs.length; wi++) {
                            const lz = wallZs[wi];
                            const depthT = (lz + 15.5) / 17.0;
                            const wallCh = depthT > 0.60 ? '#' : (depthT > 0.35 ? '+' : ':');
                            NH_VOXELS.push({ lx, ly, lz, layer: 1, kind: 'wall', cell, ch: wallCh, depthT, nx: cell.nx, ny: cell.ny });
                        }
                    }
                    NH_VOXELS.push({ lx, ly, lz: 1.4, layer: 3, kind: 'frontMask', cell, ch: '', depthT: 1, nx: 0, ny: 0 });
                    NH_VOXELS.push({ lx, ly, lz: 1.5, layer: 4, kind: 'frontFrame', cell, ch: cell.ch, depthT: 1, nx: 0, ny: 0 });
                } else if (cell.kind === 'cavity') {
                    NH_VOXELS.push({ lx, ly, lz: -0.6, layer: 2, kind: 'cavityDot', cell, ch: '.', depthT: 0, nx: 0, ny: 0 });
                } else if (cell.kind === 'prompt') {
                    NH_VOXELS.push({ lx, ly, lz: 3.8, layer: 5, kind: 'promptWall', cell, ch: '+', depthT: 0.5, nx: 0, ny: 0 });
                    NH_VOXELS.push({ lx, ly, lz: 6.7, layer: 5, kind: 'promptMask', cell, ch: '', depthT: 1, nx: 0, ny: 0 });
                    NH_VOXELS.push({ lx, ly, lz: 6.8, layer: 6, kind: 'promptFront', cell, ch: cell.ch, depthT: 1, nx: 0, ny: 0 });
                }
            }
        })();

        const NH_RENDER_ITEMS = NH_VOXELS.map(v => ({ px: 0, py: 0, pz: 0, scale: 1, v }));

        function nhHash(x, y) {
            const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
            return value - Math.floor(value);
        }

        function nhRgbCss(r, g, b, mul) {
            const k = mul === undefined ? 1 : mul;
            const cr = Math.max(0, Math.min(255, Math.round(r * k)));
            const cg = Math.max(0, Math.min(255, Math.round(g * k)));
            const cb = Math.max(0, Math.min(255, Math.round(b * k)));
            return 'rgb(' + cr + ',' + cg + ',' + cb + ')';
        }

        function nhMixRgb(r1, g1, b1, r2, g2, b2, t, mul) {
            const k = Math.max(0, Math.min(1, t));
            return nhRgbCss(
                r1 + (r2 - r1) * k,
                g1 + (g2 - g1) * k,
                b1 + (b2 - b1) * k,
                mul
            );
        }

        function nhSample3Stop(c0, c1, c2, mid, t, mul) {
            const u = Math.max(0, Math.min(1, t));
            if (u <= mid) {
                return nhMixRgb(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], mid > 0 ? u / mid : 0, mul);
            }
            return nhMixRgb(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2], mid < 1 ? (u - mid) / (1 - mid) : 1, mul);
        }

        function nhComputeLogoPose(elapsedMs, ptrX, ptrY, dragYaw, dragPitch, reducedMotion) {
            if (reducedMotion) {
                return { angleY: -0.34, angleX: 0.16, floatY: 0, specularPos: -2 };
            }
            const clampedPtrX = Math.max(-1, Math.min(1, ptrX));
            const clampedPtrY = Math.max(-1, Math.min(1, ptrY));
            const baseY = Math.sin(elapsedMs * 0.00125 - 0.85) * 0.40;
            const baseX = Math.cos(elapsedMs * 0.00095 - 0.40) * 0.16;
            const angleY = baseY + clampedPtrX * 0.44 + dragYaw;
            const angleX = Math.max(-1.05, Math.min(1.05, baseX - clampedPtrY * 0.24 + dragPitch));
            const floatY = Math.sin(elapsedMs * 0.0018) * 2.2;
            const cycle = ((elapsedMs % 4200) + 4200) % 4200;
            const specularPos = cycle < 1500 ? -0.35 + (cycle / 1500) * 1.70 : -2;
            return { angleY, angleX, floatY, specularPos };
        }

        let authSplashHasKey = ${initialHasKey ? 'true' : 'false'};
        let authSplashDismissed = false;
        try {
            if (sessionStorage.getItem('normahub_1c_auth_dismissed') === '1' || vscode.getState?.()?.authSplashDismissed === true) {
                authSplashDismissed = true;
            }
        } catch (_) {}

        let authSplashRafId = 0;
        let authSplashRunning = false;
        let authSplashLastElapsed = 0;
        let authSplashPtrX = 0;
        let authSplashPtrY = 0;
        let authSplashCurPtrX = 0;
        let authSplashCurPtrY = 0;
        let authSplashDragging = false;
        let authSplashDragLastX = 0;
        let authSplashDragLastY = 0;
        let authSplashDragTargetYaw = 0;
        let authSplashDragTargetPitch = 0;
        let authSplashDragYaw = 0;
        let authSplashDragPitch = 0;

        let nhBgCacheTick = -1;
        let nhBgCacheW = 0;
        let nhBgCacheH = 0;
        let nhBgCacheLight = null;

        function isAuthSplashActive() {
            return Boolean(!authSplashHasKey && !authSplashDismissed);
        }

        function stopAuthSplashLoop() {
            authSplashRunning = false;
            if (authSplashRafId) {
                cancelAnimationFrame(authSplashRafId);
                authSplashRafId = 0;
            }
        }

        function drawSplashBackground(bgCanvas, elapsed, reducedMotion, isLight) {
            const ctx = bgCanvas?.getContext?.('2d');
            if (!ctx) return;
            const width = Math.max(1, window.innerWidth || bgCanvas.clientWidth || 340);
            const height = Math.max(1, window.innerHeight || bgCanvas.clientHeight || 680);
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const targetW = Math.round(width * ratio);
            const targetH = Math.round(height * ratio);
            const tick = reducedMotion ? 0 : Math.floor(elapsed / 75);

            if (bgCanvas.width === targetW && bgCanvas.height === targetH && nhBgCacheTick === tick && nhBgCacheW === width && nhBgCacheH === height && nhBgCacheLight === isLight) {
                return;
            }

            if (bgCanvas.width !== targetW || bgCanvas.height !== targetH) {
                bgCanvas.width = targetW;
                bgCanvas.height = targetH;
            }
            nhBgCacheTick = tick;
            nhBgCacheW = width;
            nhBgCacheH = height;
            nhBgCacheLight = isLight;

            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.fillStyle = isLight ? '#F8F7FA' : '#09090d';
            ctx.fillRect(0, 0, width, height);

            const cellWidth = width < 600 ? 8 : 9;
            const cellHeight = 14;
            const columns = Math.ceil(width / cellWidth);
            const rows = Math.ceil(height / cellHeight);

            ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
            ctx.textAlign = 'left';

            for (let row = 0; row < rows; row++) {
                for (let col = 0; col < columns; col++) {
                    const seed = nhHash(col, row);
                    if (seed <= 0.72) continue;
                    const stream = (row + tick * (1 + (col % 3))) % rows;
                    const bright = stream < 3;
                    if (isLight) {
                        ctx.fillStyle = bright ? '#9D7FC6' : (seed > 0.94 ? '#CEC0E6' : '#E3DBEF');
                    } else {
                        ctx.fillStyle = bright ? '#70508f' : (seed > 0.94 ? '#352443' : '#1e1729');
                    }
                    const ch = NH_ASCII_GLYPHS[(col + row + Math.floor(tick / 3)) % NH_ASCII_GLYPHS.length];
                    ctx.fillText(ch, col * cellWidth, row * cellHeight + 11);
                }
            }
        }

        function drawSplashAsciiLogo3D(logoCanvas, elapsed, reducedMotion, isLight) {
            const ctx = logoCanvas?.getContext?.('2d');
            if (!ctx) return;
            const cssW = Math.max(120, logoCanvas.clientWidth || 212);
            const cssH = Math.max(100, logoCanvas.clientHeight || 184);
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const targetW = Math.round(cssW * ratio);
            const targetH = Math.round(cssH * ratio);
            if (logoCanvas.width !== targetW || logoCanvas.height !== targetH) {
                logoCanvas.width = targetW;
                logoCanvas.height = targetH;
            }
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);

            if (reducedMotion) {
                authSplashCurPtrX = 0;
                authSplashCurPtrY = 0;
                authSplashDragYaw = 0;
                authSplashDragPitch = 0;
                authSplashDragTargetYaw = 0;
                authSplashDragTargetPitch = 0;
            } else {
                authSplashCurPtrX += (authSplashPtrX - authSplashCurPtrX) * 0.14;
                authSplashCurPtrY += (authSplashPtrY - authSplashCurPtrY) * 0.14;
                if (!authSplashDragging) {
                    authSplashDragTargetYaw *= 0.92;
                    authSplashDragTargetPitch *= 0.92;
                    if (Math.abs(authSplashDragTargetYaw) < 0.001) authSplashDragTargetYaw = 0;
                    if (Math.abs(authSplashDragTargetPitch) < 0.001) authSplashDragTargetPitch = 0;
                }
                authSplashDragYaw += (authSplashDragTargetYaw - authSplashDragYaw) * 0.16;
                authSplashDragPitch += (authSplashDragTargetPitch - authSplashDragPitch) * 0.16;
            }

            const pose = nhComputeLogoPose(
                elapsed,
                authSplashCurPtrX,
                authSplashCurPtrY,
                authSplashDragYaw,
                authSplashDragPitch,
                reducedMotion
            );

            const stage = document.getElementById('nhAsciiStage');
            if (stage) {
                stage.style.setProperty('--nh-rx', (pose.angleX * 57.2958).toFixed(2) + 'deg');
                stage.style.setProperty('--nh-ry', (pose.angleY * 57.2958).toFixed(2) + 'deg');
            }

            const fit = Math.min(
                (cssW - 26) / (NH_LOGO_COLS * NH_BASE_CELL_W),
                (cssH - 22) / (NH_LOGO_ROWS_COUNT * NH_BASE_CELL_H)
            );
            const cx = cssW * 0.5;
            const cy = cssH * 0.5 - 2 + pose.floatY;

            // Soft ambient aura & elliptical ground shadow under the floating 3D object
            const auraR = Math.max(cssW, cssH) * 0.46;
            const auraGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, auraR);
            if (isLight) {
                auraGrad.addColorStop(0, 'rgba(109, 40, 217, 0.10)');
                auraGrad.addColorStop(0.55, 'rgba(109, 40, 217, 0.02)');
                auraGrad.addColorStop(1, 'rgba(248, 247, 250, 0)');
            } else {
                auraGrad.addColorStop(0, 'rgba(168, 85, 247, 0.16)');
                auraGrad.addColorStop(0.55, 'rgba(168, 85, 247, 0.04)');
                auraGrad.addColorStop(1, 'rgba(9, 9, 13, 0)');
            }
            ctx.fillStyle = auraGrad;
            ctx.fillRect(0, 0, cssW, cssH);

            const cosY = Math.cos(pose.angleY);
            const sinY = Math.sin(pose.angleY);
            const cosX = Math.cos(pose.angleX);
            const sinX = Math.sin(pose.angleX);

            const shadowScale = 1 - pose.floatY * 0.018;
            const shadowX = cx + sinY * 8 * fit;
            const shadowY = Math.min(cssH - 8, cy + 75 * fit);
            const shadowRx = Math.max(24, (56 * Math.max(0.45, Math.abs(cosY)) + 14) * fit * shadowScale);
            const shadowRy = Math.max(5, 8.5 * fit * shadowScale);
            ctx.save();
            ctx.translate(shadowX, shadowY);
            ctx.scale(1, shadowRy / shadowRx);
            const shadowGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, shadowRx);
            if (isLight) {
                shadowGrad.addColorStop(0, 'rgba(76, 29, 149, 0.14)');
                shadowGrad.addColorStop(0.65, 'rgba(76, 29, 149, 0.05)');
                shadowGrad.addColorStop(1, 'rgba(248, 247, 250, 0)');
            } else {
                shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.44)');
                shadowGrad.addColorStop(0.6, 'rgba(88, 28, 135, 0.22)');
                shadowGrad.addColorStop(1, 'rgba(9, 9, 13, 0)');
            }
            ctx.fillStyle = shadowGrad;
            ctx.beginPath();
            ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            const fov = 290;
            for (let i = 0; i < NH_RENDER_ITEMS.length; i++) {
                const item = NH_RENDER_ITEMS[i];
                const v = item.v;
                const lx = v.lx * fit;
                const ly = v.ly * fit;
                const lz = v.lz * fit;

                const x1 = lx * cosY - lz * sinY;
                const z1 = lx * sinY + lz * cosY;
                const y2 = ly * cosX - z1 * sinX;
                const z2 = ly * sinX + z1 * cosX;

                const scale = fov / Math.max(70, fov - z2);
                item.px = cx + x1 * scale;
                item.py = cy + y2 * scale;
                item.pz = z2;
                item.scale = scale;
            }

            const frontFaceZ = cosY * cosX;
            const depthDir = frontFaceZ >= 0 ? 1 : -1;
            NH_RENDER_ITEMS.sort((a, b) => ((a.v.lz - b.v.lz) * depthDir) || (a.pz - b.pz));

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            const tick = reducedMotion ? 0 : Math.floor(elapsed / 75);
            const scanRow = 3 + ((elapsed * 0.0045) % 13);
            const facingMul = 0.88 + Math.max(0, frontFaceZ) * 0.24;
            const backFacing = Math.max(0, -frontFaceZ);

            const darkFront = [[183, 139, 255], [214, 158, 255], [244, 143, 216]];
            const lightFront = [[76, 29, 149], [109, 40, 217], [162, 28, 175]];
            const darkWall = [[33, 15, 56], [77, 34, 130], [139, 68, 201]];
            const lightWall = [[217, 204, 250], [181, 148, 240], [131, 82, 214]];

            let lastFont = '';
            let lastFill = '';
            const occFill = isLight ? 'rgba(248, 247, 250, 0.94)' : 'rgba(9, 9, 13, 0.94)';

            for (let i = 0; i < NH_RENDER_ITEMS.length; i++) {
                const item = NH_RENDER_ITEMS[i];
                const v = item.v;
                const cell = v.cell;

                if (v.kind === 'frontMask') {
                    if (frontFaceZ >= 0) {
                        if (lastFill !== occFill) { ctx.fillStyle = occFill; lastFill = occFill; }
                        const rw = NH_BASE_CELL_W * fit * item.scale * 1.04;
                        const rh = NH_BASE_CELL_H * fit * item.scale * 1.02;
                        ctx.fillRect(item.px - rw * 0.5, item.py - rh * 0.5, rw, rh);
                    }
                    continue;
                }
                if (v.kind === 'backMask') {
                    if (frontFaceZ < 0) {
                        if (lastFill !== occFill) { ctx.fillStyle = occFill; lastFill = occFill; }
                        const rw = NH_BASE_CELL_W * fit * item.scale * 1.04;
                        const rh = NH_BASE_CELL_H * fit * item.scale * 1.02;
                        ctx.fillRect(item.px - rw * 0.5, item.py - rh * 0.5, rw, rh);
                    }
                    continue;
                }
                if (v.kind === 'promptMask') {
                    if (lastFill !== occFill) { ctx.fillStyle = occFill; lastFill = occFill; }
                    const rw = NH_BASE_CELL_W * fit * item.scale * 1.02;
                    const rh = NH_BASE_CELL_H * fit * item.scale * 1.00;
                    ctx.fillRect(item.px - rw * 0.5, item.py - rh * 0.5, rw, rh);
                    continue;
                }

                let fill = '';
                let ch = v.ch;
                let baseFont = 7.0;
                let fontWeight = '';
                let offsetX = 0;

                if (v.kind === 'cavityDot') {
                    baseFont = 6.0;
                    const wave = reducedMotion ? 0 : Math.max(0, 1 - Math.abs(cell.y - scanRow) / 1.4);
                    fill = isLight
                        ? nhMixRgb(196, 181, 227, 139, 92, 246, wave)
                        : nhMixRgb(59, 40, 92, 125, 91, 166, wave);
                    if (wave > 0.60) ch = ':';
                } else if (v.kind === 'frame') {
                    fill = isLight
                        ? nhMixRgb(190, 170, 242, 162, 132, 226, cell.u, 1 - backFacing * 0.25)
                        : nhMixRgb(36, 16, 62, 64, 24, 98, cell.u, 0.90 + backFacing * 0.65);
                } else if (v.kind === 'wall') {
                    const nx1 = v.nx * cosY;
                    const nz1 = v.nx * sinY;
                    const ny2 = v.ny * cosX - nz1 * sinX;
                    const nz2 = v.ny * sinX + nz1 * cosX;
                    const ndotl = nx1 * -0.65 + ny2 * -0.55 + nz2 * 0.52;

                    if (isLight) {
                        const base = nhSample3Stop(lightWall[0], lightWall[1], lightWall[2], 0.5, v.depthT);
                        if (ndotl < -0.05) {
                            const parts = base.slice(4, -1).split(',');
                            fill = nhMixRgb(Number(parts[0]), Number(parts[1]), Number(parts[2]), 91, 33, 182, Math.min(0.72, -ndotl * 0.68));
                        } else if (ndotl > 0.08) {
                            const parts = base.slice(4, -1).split(',');
                            fill = nhMixRgb(Number(parts[0]), Number(parts[1]), Number(parts[2]), 237, 233, 254, Math.min(0.26, ndotl * 0.26));
                        } else {
                            fill = base;
                        }
                    } else {
                        const lightMul = Math.max(0.28, Math.min(1.18, 0.68 + ndotl * 0.48));
                        const base = nhSample3Stop(darkWall[0], darkWall[1], darkWall[2], 0.5, v.depthT);
                        const parts = base.slice(4, -1).split(',');
                        fill = nhMixRgb(Number(parts[0]), Number(parts[1]), Number(parts[2]), 178, 72, 184, cell.u * 0.35 * v.depthT, lightMul);
                    }
                } else if (v.kind === 'frontFrame') {
                    baseFont = 7.6;
                    fontWeight = '700 ';
                    const diag = cell.u * 0.72 + cell.v * 0.45;
                    const specRaw = pose.specularPos > -1.5 ? Math.max(0, 1 - Math.abs(diag - pose.specularPos) / 0.16) : 0;
                    const spec = specRaw * specRaw;
                    const glitch = !reducedMotion && tick > 0 && tick % 29 === 0 && cell.y % 4 === 0;

                    if (isLight) {
                        const base = nhSample3Stop(lightFront[0], lightFront[1], lightFront[2], 0.55, cell.u, 0.86 + cell.br * 0.16);
                        if (spec > 0.02) {
                            const parts = base.slice(4, -1).split(',');
                            fill = nhMixRgb(Number(parts[0]), Number(parts[1]), Number(parts[2]), 217, 70, 239, spec * 0.65);
                        } else {
                            fill = base;
                        }
                    } else {
                        const brMul = (0.78 + cell.br * 0.24) * facingMul;
                        const base = nhSample3Stop(darkFront[0], darkFront[1], darkFront[2], 0.55, cell.u, brMul);
                        if (spec > 0.02) {
                            const parts = base.slice(4, -1).split(',');
                            fill = nhMixRgb(Number(parts[0]), Number(parts[1]), Number(parts[2]), 251, 244, 255, spec * 0.78);
                        } else {
                            fill = base;
                        }
                    }

                    if (glitch) {
                        ch = NH_ASCII_GLYPHS[(tick + cell.x) % NH_ASCII_GLYPHS.length];
                        offsetX = 2.0 * fit;
                    } else if (spec > 0.68) {
                        ch = '@';
                    }
                } else if (v.kind === 'promptWall') {
                    baseFont = 6.8;
                    fill = isLight ? '#A78BFA' : '#5B21B6';
                } else if (v.kind === 'promptFront') {
                    baseFont = 8.0;
                    fontWeight = '700 ';
                    if (isLight) {
                        fill = cell.br > 0.85 ? '#3B0764' : '#5B21B6';
                    } else {
                        const specPulse = pose.specularPos > 0.1 && pose.specularPos < 0.75;
                        fill = specPulse ? '#FFFFFF' : (cell.br > 0.85 ? '#F8F2FF' : '#E9D5FF');
                    }
                }

                const fontSize = Math.max(5.0, Math.round(baseFont * fit * item.scale * 2) / 2);
                const fontStr = fontWeight + fontSize.toFixed(1) + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
                if (fontStr !== lastFont) {
                    ctx.font = fontStr;
                    lastFont = fontStr;
                }
                if (fill !== lastFill) {
                    ctx.fillStyle = fill;
                    lastFill = fill;
                }
                ctx.fillText(ch, item.px + offsetX, item.py);
            }
        }

        function renderSplashFrame(elapsed) {
            authSplashLastElapsed = elapsed;
            const bgCanvas = document.getElementById('authSplashBgCanvas');
            const logoCanvas = document.getElementById('nhAsciiLogoCanvas');
            const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const isLight = document.body.classList.contains('theme-warm-sand');
            drawSplashBackground(bgCanvas, elapsed, reducedMotion, isLight);
            drawSplashAsciiLogo3D(logoCanvas, elapsed, reducedMotion, isLight);
        }

        function startAuthSplashLoop() {
            if (!isAuthSplashActive() || document.hidden) {
                stopAuthSplashLoop();
                return;
            }
            const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            renderSplashFrame(authSplashLastElapsed);
            if (reducedMotion || authSplashRunning) return;

            authSplashRunning = true;
            const start = performance.now() - authSplashLastElapsed;
            let lastFrame = 0;

            const step = now => {
                if (!authSplashRunning || !isAuthSplashActive() || document.hidden) {
                    stopAuthSplashLoop();
                    return;
                }
                authSplashRafId = requestAnimationFrame(step);
                if (now - lastFrame < 1000 / 50) return;
                lastFrame = now;
                renderSplashFrame(Math.max(0, now - start));
            };
            authSplashRafId = requestAnimationFrame(step);
        }

        function syncAuthSplashVisibility() {
            const active = isAuthSplashActive();
            document.body.classList.toggle('auth-splash-active', active);
            const splash = document.getElementById('authSplash');
            if (splash) {
                splash.classList.toggle('is-hidden', !active);
                splash.style.display = active ? 'flex' : 'none';
                splash.setAttribute('aria-hidden', active ? 'false' : 'true');
            }
            if (active) {
                startAuthSplashLoop();
            } else {
                stopAuthSplashLoop();
            }
        }

        function setSplashKeyVisible(visible) {
            const input = document.getElementById('authSplashKeyInput');
            const eyeBtn = document.getElementById('authSplashEyeBtn');
            if (input) input.type = visible ? 'text' : 'password';
            if (eyeBtn) {
                const openIcon = eyeBtn.querySelector('.eye-open');
                const closedIcon = eyeBtn.querySelector('.eye-closed');
                if (openIcon) {
                    openIcon.classList.toggle('is-hidden', visible);
                    openIcon.style.display = visible ? 'none' : 'block';
                }
                if (closedIcon) {
                    closedIcon.classList.toggle('is-hidden', !visible);
                    closedIcon.style.display = visible ? 'block' : 'none';
                }
                const labelKey = visible ? 'Скрыть API-ключ' : 'Показать API-ключ';
                eyeBtn.dataset.i18nAriaLabel = labelKey;
                eyeBtn.dataset.i18nTitle = labelKey;
                const translated = typeof t === 'function' ? t(labelKey) : labelKey;
                eyeBtn.setAttribute('aria-label', translated);
                eyeBtn.setAttribute('title', translated);
            }
        }

        function toggleSplashKeyVisibility() {
            const input = document.getElementById('authSplashKeyInput');
            const nextVisible = !input || input.type === 'password';
            setSplashKeyVisible(nextVisible);
            input?.focus();
        }

        let selectedSplashProvider = 'normahub';
        const splashProviderPresets = {
            normahub: ['api.normahub.cc', 'OAuth + Key', 'Вставьте ключ nr_hub_…', true],
            openai: ['api.openai.com/v1', 'API Key only', 'sk-proj-…', false],
            gemini: ['generativelanguage.googleapis.com', 'API Key only', 'AIza…', false],
            deepseek: ['api.deepseek.com/v1', 'API Key only', 'sk-…', false],
            ollama: ['127.0.0.1:11434/v1', 'Loopback', 'Ключ не требуется (loopback)', true],
        };

        function syncSplashProviderUi() {
            const spec = splashProviderPresets[selectedSplashProvider] || splashProviderPresets.normahub;
            document.querySelectorAll('#authSplashProviderPills [data-splash-provider]').forEach(btn => {
                const active = btn.dataset.splashProvider === selectedSplashProvider;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            const hostEl = document.getElementById('authSplashHostHint');
            if (hostEl) {
                if (typeof setLocalizedText === 'function') {
                    setLocalizedText(hostEl, 'Шлюз: {url}', { url: spec[0] });
                } else {
                    hostEl.textContent = 'Шлюз: ' + spec[0];
                }
            }
            const modeEl = document.getElementById('authSplashAuthMode');
            if (modeEl) modeEl.textContent = spec[1];
            const input = document.getElementById('authSplashKeyInput');
            if (input) {
                if (spec[3]) {
                    input.setAttribute('data-i18n-placeholder', spec[2]);
                    input.placeholder = typeof t === 'function' ? t(spec[2]) : spec[2];
                } else {
                    input.removeAttribute('data-i18n-placeholder');
                    input.placeholder = spec[2];
                }
            }
            setSplashKeyMismatch('', [], '');
        }

        function setManualKeyBoxOpen(open) {
            const box = document.getElementById('authManualKeyBox');
            const toggleBtn = document.getElementById('authToggleKeyBtn');
            const label = document.getElementById('authToggleKeyBtnLabel');
            if (box) {
                box.classList.toggle('is-hidden', !open);
                box.style.display = open ? 'flex' : 'none';
            }
            if (toggleBtn) toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (label) {
                const key = 'API-ключ или свой провайдер';
                label.dataset.i18n = key;
                label.textContent = typeof t === 'function' ? t(key) : key;
            }
            if (!open) {
                setSplashKeyVisible(false);
                setSplashKeyMismatch('', [], '');
            }
        }

        function toggleManualKeyBox() {
            const box = document.getElementById('authManualKeyBox');
            const shouldOpen = !box || box.classList.contains('is-hidden') || box.style.display === 'none';
            setManualKeyBoxOpen(shouldOpen);
            if (shouldOpen) {
                document.getElementById('authSplashKeyInput')?.focus();
            }
        }

        function startNormahubSignIn() {
            vscode.postMessage({ type: 'startNormahubAuth' });
            handleAuthFlowStarted();
        }

        function handleAuthFlowStarted() {
            const status = document.getElementById('authSplashStatus');
            const msg = 'Открываем normahub.cc. После входа вставьте API-ключ ниже или дождитесь возврата в редактор.';
            if (status) {
                status.textContent = typeof t === 'function' ? t(msg) : msg;
                status.classList.remove('is-hidden');
                status.style.display = 'block';
            }
            setManualKeyBoxOpen(true);
        }

        function detectSplashKeyProviders(key) {
            const v = String(key || '').trim();
            if (!v) return [];
            if (v.startsWith('nr_hub_')) return ['normahub'];
            if (v.startsWith('AIza')) return ['gemini'];
            if (v.startsWith('sk-or-')) return ['openrouter'];
            if (v.startsWith('sk-')) return ['openai', 'deepseek'];
            return [];
        }

        function providerShortLabelForUi(id) {
            if (typeof providerDefaults !== 'undefined' && providerDefaults[id] && providerDefaults[id][5]) {
                return providerDefaults[id][5];
            }
            const fallbacks = { normahub: 'NormaHub', openai: 'OpenAI', gemini: 'Gemini', deepseek: 'DeepSeek', openrouter: 'OpenRouter' };
            return fallbacks[id] || id;
        }

        function setSplashKeyMismatch(errText, suggestedIds, keyValue) {
            const err = document.getElementById('authSplashKeyError');
            const suggestRow = document.getElementById('authSplashSuggestRow');
            if (err) {
                if (errText) {
                    err.textContent = errText;
                    err.classList.remove('is-hidden');
                    err.style.display = 'block';
                } else {
                    err.classList.add('is-hidden');
                    err.style.display = 'none';
                    err.textContent = '';
                }
            }
            if (suggestRow) {
                suggestRow.innerHTML = '';
                if (Array.isArray(suggestedIds) && suggestedIds.length > 0 && keyValue) {
                    for (const pid of suggestedIds) {
                        const actionBtn = document.createElement('button');
                        actionBtn.type = 'button';
                        actionBtn.className = 'auth-splash-suggest-btn';
                        const label = providerShortLabelForUi(pid);
                        actionBtn.textContent = typeof t === 'function'
                            ? t('Подключить как {provider}', { provider: label })
                            : ('Подключить как ' + label);
                        actionBtn.addEventListener('click', () => {
                            const saveBtn = document.getElementById('authSplashSaveBtn');
                            if (saveBtn) saveBtn.disabled = true;
                            vscode.postMessage({ type: 'saveProviderKey', providerId: pid, value: keyValue });
                        });
                        suggestRow.appendChild(actionBtn);
                    }
                    suggestRow.classList.remove('is-hidden');
                } else {
                    suggestRow.classList.add('is-hidden');
                }
            }
        }

        function handleAuthSplashKeyMismatch(message) {
            const saveBtn = document.getElementById('authSplashSaveBtn');
            if (saveBtn) saveBtn.disabled = false;
            const rawValue = (document.getElementById('authSplashKeyInput')?.value || '').trim();
            setSplashKeyMismatch(message.message || '', message.suggested || [], rawValue);
        }

        function submitSplashApiKey() {
            const input = document.getElementById('authSplashKeyInput');
            const btn = document.getElementById('authSplashSaveBtn');
            const rawValue = (input?.value || '').trim();
            if (selectedSplashProvider === 'ollama' && !rawValue) {
                setSplashKeyMismatch('', [], '');
                if (btn) btn.disabled = true;
                vscode.postMessage({ type: 'selectProvider', providerId: 'ollama' });
                return;
            }
            if (selectedSplashProvider !== 'normahub') {
                if (!rawValue) {
                    const msg = 'Введите API-ключ. Для удаления используйте отдельную кнопку.';
                    setSplashKeyMismatch(typeof t === 'function' ? t(msg) : msg, [], '');
                    input?.focus();
                    return;
                }
                setSplashKeyMismatch('', [], '');
                if (btn) btn.disabled = true;
                vscode.postMessage({ type: 'saveProviderKey', providerId: selectedSplashProvider, value: rawValue });
                return;
            }
            if (!rawValue) {
                const msg = 'Введите API-ключ формата nr_hub_…';
                setSplashKeyMismatch(typeof t === 'function' ? t(msg) : msg, [], '');
                input?.focus();
                return;
            }
            if (!rawValue.startsWith('nr_hub_')) {
                const suggested = detectSplashKeyProviders(rawValue);
                if (suggested.length > 0) {
                    const providerLabel = suggested.map(providerShortLabelForUi).join(' / ');
                    const errText = typeof t === 'function'
                        ? t('Это не ключ NormaHub (nr_hub_…). Похоже на ключ {provider} — подключите его как отдельного провайдера.', { provider: providerLabel })
                        : ('Это не ключ NormaHub (nr_hub_…). Похоже на ключ ' + providerLabel + ' — подключите его как отдельного провайдера.');
                    setSplashKeyMismatch(errText, suggested, rawValue);
                } else {
                    const errText = typeof t === 'function'
                        ? t('Ключ NormaHub начинается с nr_hub_. Для другого провайдера выберите его в Настройках.')
                        : 'Ключ NormaHub начинается с nr_hub_. Для другого провайдера выберите его в Настройках.';
                    setSplashKeyMismatch(errText, [], '');
                }
                input?.focus();
                return;
            }
            setSplashKeyMismatch('', [], '');
            if (btn) btn.disabled = true;
            vscode.postMessage({ type: 'saveKey', value: rawValue, source: 'splash' });
        }

        function continueWithoutAuth(skipFocus) {
            authSplashDismissed = true;
            try {
                sessionStorage.setItem('normahub_1c_auth_dismissed', '1');
            } catch (_) {}
            if (vscode.setState) {
                vscode.setState({ ...(vscode.getState ? vscode.getState() : {}), authSplashDismissed: true });
            }
            syncAuthSplashVisibility();
            if (!skipFocus) {
                document.getElementById('cockpitPromptInput')?.focus();
            }
        }

        function openOtherProvidersSettings() {
            continueWithoutAuth(true);
            if (typeof selectSubTool === 'function') {
                selectSubTool('settings');
            }
            document.getElementById('providerPresetSelect')?.focus();
        }

        function openAuthSplash() {
            authSplashDismissed = false;
            try {
                sessionStorage.removeItem('normahub_1c_auth_dismissed');
            } catch (_) {}
            if (vscode.setState) {
                vscode.setState({ ...(vscode.getState ? vscode.getState() : {}), authSplashDismissed: false });
            }
            syncAuthSplashVisibility();
            document.getElementById('authSignInBtn')?.focus();
        }

        function handleAuthSplashSidebarStatus(message) {
            const hasKey = Boolean(
                message.hasKey
                || message.gatewayActive
                || (message.maskedKey && message.maskedKey !== 'Не задан' && message.maskedKey !== 'Not configured')
            );
            const saveBtn = document.getElementById('authSplashSaveBtn');
            if (saveBtn) saveBtn.disabled = false;
            if (hasKey) {
                authSplashHasKey = true;
                setSplashKeyVisible(false);
                const input = document.getElementById('authSplashKeyInput');
                if (input) input.value = '';
                setSplashKeyMismatch('', [], '');
                const status = document.getElementById('authSplashStatus');
                if (status) {
                    status.classList.add('is-hidden');
                    status.style.display = 'none';
                    status.textContent = '';
                }
                syncAuthSplashVisibility();
            } else {
                authSplashHasKey = false;
            }
        }

        function initAuthSplashTilt() {
            const splash = document.getElementById('authSplash');
            const stage = document.getElementById('nhAsciiStage');
            const logoCanvas = document.getElementById('nhAsciiLogoCanvas');
            if (!splash || !stage) return;

            const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (reduced) {
                stage.style.setProperty('--nh-rx', '9.17deg');
                stage.style.setProperty('--nh-ry', '-19.48deg');
                return;
            }

            splash.addEventListener('pointermove', event => {
                const rect = splash.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                authSplashPtrX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
                authSplashPtrY = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
                stage.style.setProperty('--nh-rx', (-authSplashPtrY * 13.75).toFixed(2) + 'deg');
                stage.style.setProperty('--nh-ry', (authSplashPtrX * 25.21).toFixed(2) + 'deg');
            });

            splash.addEventListener('pointerleave', () => {
                authSplashPtrX = 0;
                authSplashPtrY = 0;
            });

            if (logoCanvas) {
                logoCanvas.addEventListener('pointerdown', event => {
                    authSplashDragging = true;
                    authSplashDragLastX = event.clientX;
                    authSplashDragLastY = event.clientY;
                    logoCanvas.classList.add('is-dragging');
                    if (typeof logoCanvas.setPointerCapture === 'function') {
                        try { logoCanvas.setPointerCapture(event.pointerId); } catch (_) {}
                    }
                });

                window.addEventListener('pointermove', event => {
                    if (!authSplashDragging) return;
                    const dx = event.clientX - authSplashDragLastX;
                    const dy = event.clientY - authSplashDragLastY;
                    authSplashDragLastX = event.clientX;
                    authSplashDragLastY = event.clientY;
                    authSplashDragTargetYaw += dx * 0.014;
                    authSplashDragTargetPitch = Math.max(-0.75, Math.min(0.75, authSplashDragTargetPitch + dy * 0.010));
                });

                const stopDrag = () => {
                    if (!authSplashDragging) return;
                    authSplashDragging = false;
                    logoCanvas.classList.remove('is-dragging');
                };
                window.addEventListener('pointerup', stopDrag);
                window.addEventListener('pointercancel', stopDrag);
            }
        }

        function initAuthSplash() {
            const splash = document.getElementById('authSplash');
            if (!splash) return;
            document.getElementById('authSignInBtn')?.addEventListener('click', startNormahubSignIn);
            document.getElementById('authToggleKeyBtn')?.addEventListener('click', toggleManualKeyBox);
            document.getElementById('authSplashEyeBtn')?.addEventListener('click', toggleSplashKeyVisibility);
            document.getElementById('authSplashSaveBtn')?.addEventListener('click', submitSplashApiKey);
            document.getElementById('authOtherProviderBtn')?.addEventListener('click', openOtherProvidersSettings);
            document.getElementById('authContinueGuestBtn')?.addEventListener('click', () => continueWithoutAuth(false));
            document.querySelectorAll('#authSplashProviderPills [data-splash-provider]').forEach(pillBtn => {
                pillBtn.addEventListener('click', () => {
                    selectedSplashProvider = pillBtn.dataset.splashProvider || 'normahub';
                    syncSplashProviderUi();
                    document.getElementById('authSplashKeyInput')?.focus();
                });
            });
            syncSplashProviderUi();
            const keyInput = document.getElementById('authSplashKeyInput');
            if (keyInput) {
                keyInput.addEventListener('input', () => {
                    const saveBtn = document.getElementById('authSplashSaveBtn');
                    if (saveBtn) saveBtn.disabled = false;
                    setSplashKeyMismatch('', [], '');
                });
                keyInput.addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        submitSplashApiKey();
                    }
                });
            }
            window.addEventListener('resize', () => {
                nhBgCacheTick = -1;
                if (isAuthSplashActive()) renderSplashFrame(authSplashLastElapsed);
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    stopAuthSplashLoop();
                } else if (isAuthSplashActive()) {
                    nhBgCacheTick = -1;
                    startAuthSplashLoop();
                }
            });
            if (typeof MutationObserver === 'function') {
                new MutationObserver(() => {
                    nhBgCacheTick = -1;
                    if (isAuthSplashActive()) renderSplashFrame(authSplashLastElapsed);
                }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
            }
            initAuthSplashTilt();
            syncAuthSplashVisibility();
        }
    `;
}
