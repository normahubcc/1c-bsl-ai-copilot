/**
 * Norma Studio v2 unauthorized start screen: jewel-crafted centerpiece with
 * radial dot-wave backdrop, official Norma emblem, and 2-tier auth dock.
 */
export const authSplashStyles = `
        body.auth-splash-active > :not(#authSplash):not(#toast) {
            display: none !important;
        }
        body.auth-splash-active {
            padding: 0 !important;
            background: var(--bg-main);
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
            max-width: 360px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: clamp(8px, 4vh, 32px) 0 12px;
            box-sizing: border-box;
        }
        .auth-splash-hero {
            width: 100%;
            max-width: 340px;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            gap: 17px;
            padding: 14px 4px;
            box-sizing: border-box;
        }
        .auth-emblem-wrap {
            position: relative;
            display: inline-grid;
            place-items: center;
        }
        .auth-emblem-glow {
            position: absolute;
            inset: -26px;
            border-radius: 999px;
            background: radial-gradient(circle, rgba(124, 58, 237, 0.28) 0%, transparent 70%);
            filter: blur(14px);
            pointer-events: none;
        }
        body.theme-warm-sand .auth-emblem-glow {
            background: radial-gradient(circle, rgba(109, 40, 217, 0.16) 0%, transparent 70%);
        }
        .auth-emblem {
            position: relative;
            width: 86px;
            height: 86px;
            border-radius: 24px;
            display: inline-grid;
            place-items: center;
            background: linear-gradient(155deg, #25252D 0%, #141418 100%);
            border: 1px solid rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 8px 24px -6px rgba(0, 0, 0, 0.42);
            overflow: hidden;
        }
        body.theme-warm-sand .auth-emblem {
            background: linear-gradient(155deg, #FFFFFF 0%, #EFECE6 100%);
            border-color: rgba(20, 20, 24, 0.14);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.90), 0 6px 18px -6px rgba(20, 20, 24, 0.12);
        }
        .auth-emblem-img {
            width: 54px;
            height: 54px;
            object-fit: contain;
            display: block;
            border-radius: 11px;
        }
        .auth-emblem-svg {
            width: 54px;
            height: 54px;
            display: block;
            color: var(--text-main);
        }
        .auth-emblem-svg-accent {
            stroke: var(--btn-primary);
        }
        .auth-splash-copy {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 6px;
            max-width: 100%;
        }
        .auth-splash-title {
            margin: 0;
            font-size: 22px;
            font-weight: 600;
            line-height: 1.25;
            letter-spacing: -0.02em;
            color: var(--text-main);
        }
        .auth-splash-subtitle {
            margin: 0;
            max-width: 298px;
            font-size: 13.8px;
            line-height: 1.55;
            color: var(--text-secondary);
        }

        .auth-splash-dock {
            width: 100%;
            max-width: 336px;
            margin-top: auto;
            flex-shrink: 0;
            padding: 8px 0 4px;
            background: transparent;
            box-shadow: none;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            box-sizing: border-box;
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
            background-color: var(--btn-primary-hover);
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
        .auth-splash-primary-btn svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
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
            margin-top: 2px;
            padding-top: 2px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2px;
            text-align: center;
            flex-shrink: 0;
        }
        .auth-splash-guide-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: auto;
            padding: 2px 8px;
            border: 0;
            background: transparent;
            color: var(--text-muted);
            font-family: inherit;
            font-size: 11px;
            font-weight: 500;
            line-height: 1.25;
            cursor: pointer;
            text-decoration: underline;
            text-underline-offset: 2px;
        }
        .auth-splash-guide-btn:hover {
            color: var(--text-main);
            background: transparent;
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
            background: transparent;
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
            background: transparent;
            box-shadow: none;
            color: #52525E;
        }
        .auth-splash-guest-btn:hover,
        .auth-splash-guest-btn:focus-visible {
            background: transparent;
            box-shadow: none;
            color: var(--text-secondary);
            text-decoration: underline;
            text-underline-offset: 3px;
        }
        body.theme-warm-sand .auth-splash-guest-btn:hover,
        body.theme-warm-sand .auth-splash-guest-btn:focus-visible {
            background: transparent;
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
                padding: 6px 0 8px;
            }
            .auth-emblem {
                width: 72px;
                height: 72px;
                border-radius: 20px;
            }
            .auth-emblem-img,
            .auth-emblem-svg {
                width: 44px;
                height: 44px;
            }
            .auth-splash-title {
                font-size: 19px;
            }
            .auth-splash-subtitle {
                max-width: 100%;
                font-size: 13px;
            }
            .auth-splash-dock {
                padding: 6px 0 2px;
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

function escapeAttr(value: string): string {
    return value.replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]!));
}

export function authSplashMarkup(normahubLogoUri: string, initialHasKey: boolean): string {
    const emblemContent = normahubLogoUri
        ? `<img class="auth-emblem-img" src="${escapeAttr(normahubLogoUri)}" alt="" width="54" height="54"/>`
        : `<svg class="auth-emblem-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.75 18V6L14.5 18V6"/><path class="auth-emblem-svg-accent" d="M16.8 18H20" stroke-width="2.7"/></svg>`;

    return `    <!-- Начальная заставка (Auth Splash) в стиле Norma Studio v2 -->
    <section id="authSplash" class="auth-splash${initialHasKey ? ' is-hidden' : ''}" role="region" aria-labelledby="authSplashTitle" aria-hidden="${initialHasKey ? 'true' : 'false'}">
        <canvas id="authSplashBgCanvas" class="auth-splash-bg-canvas" aria-hidden="true"></canvas>

        <div class="auth-splash-center">
            <div class="auth-splash-hero">
                <div class="auth-emblem-wrap">
                    <div class="auth-emblem-glow" aria-hidden="true"></div>
                    <div id="authSplashEmblem" class="auth-emblem" aria-hidden="true">${emblemContent}</div>
                </div>
                <div class="auth-splash-copy">
                    <h1 id="authSplashTitle" class="auth-splash-title" tabindex="-1" data-i18n-preserve>1C Copilot</h1>
                    <p id="authSplashSubtitle" class="auth-splash-subtitle"><span data-i18n="Инженерный ИИ-ассистент BSL, конструкторы запросов и контроль стандартов ИТС">Инженерный ИИ-ассистент BSL, конструкторы запросов и контроль стандартов ИТС</span></p>
                </div>
            </div>
        </div>

        <div class="auth-splash-dock">
            <div class="auth-splash-actions">
                <button id="authSignInBtn" class="auth-splash-primary-btn" type="button">
                    <span data-i18n="Войти через Norma">Войти через Norma</span>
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
                            <button type="button" class="auth-provider-pill is-active" data-splash-provider="normahub" data-i18n-preserve>Norma</button>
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
                                <label class="sr-only" for="authSplashKeyInput"><span data-i18n="API-ключ Norma">API-ключ Norma</span></label>
                                <input id="authSplashKeyInput" type="password" class="auth-splash-input" autocomplete="off" spellcheck="false" placeholder="Вставьте ключ nr_hub_…" data-i18n-placeholder="Вставьте ключ nr_hub_…" aria-label="API-ключ Norma" data-i18n-aria-label="API-ключ Norma">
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
                <button id="authMasterGuideBtn" class="auth-splash-guide-btn" type="button">
                    <span data-i18n="Пройти пошаговый Мастер-гайд (60 сек)">Пройти пошаговый Мастер-гайд (60 сек)</span>
                </button>
            </div>
        </div>
    </section>`;
}

/** Static Auth Splash runtime logic (reads `authSplashHasKey` from page bootstrap). */
export function authSplashRuntimeScript(): string {
    return `
        // Norma Studio v2 Auth Splash: subtle radial dot-wave field + 2-tier auth dock
        let authSplashDismissed = false;
        try {
            if (sessionStorage.getItem('normahub_1c_auth_dismissed') === '1' || vscode.getState?.()?.authSplashDismissed === true) {
                authSplashDismissed = true;
            }
        } catch (_) {}

        let authSplashRafId = 0;
        let authSplashRunning = false;
        let authSplashLastElapsed = 0;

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

        function drawSplashDotField(bgCanvas, elapsed, reducedMotion, isLight) {
            const ctx = bgCanvas?.getContext?.('2d');
            if (!ctx) return;
            const width = Math.max(1, window.innerWidth || bgCanvas.clientWidth || 340);
            const height = Math.max(1, window.innerHeight || bgCanvas.clientHeight || 680);
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const targetW = Math.round(width * ratio);
            const targetH = Math.round(height * ratio);
            if (bgCanvas.width !== targetW || bgCanvas.height !== targetH) {
                bgCanvas.width = targetW;
                bgCanvas.height = targetH;
            }

            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const step = 22;
            const cols = Math.max(1, Math.floor(width / step));
            const rows = Math.max(1, Math.floor(height / step));
            const x0 = Math.max(11, (width - (cols - 1) * step) * 0.5);
            const cx = width * 0.5;
            const cy = height * 0.40;
            const maxR = Math.min(250, Math.max(175, width * 0.68));
            const t = reducedMotion ? 0 : elapsed * 0.03;

            for (let r = 0; r < rows; r++) {
                const y = r * step + 11;
                const dy = y - cy;
                for (let c = 0; c < cols; c++) {
                    const x = x0 + c * step;
                    const dx = x - cx;
                    const dist = Math.hypot(dx, dy);
                    const wave = Math.sin(dist * 0.035 - t * 0.035 + c * 0.2) * 0.5 + 0.5;
                    const alpha = Math.max(0.02, (1 - Math.min(dist / maxR, 1)) * 0.22 * wave);
                    ctx.fillStyle = isLight
                        ? ('rgba(109, 40, 217, ' + (alpha * 0.72).toFixed(3) + ')')
                        : ('rgba(167, 139, 250, ' + alpha.toFixed(3) + ')');
                    ctx.beginPath();
                    ctx.arc(x, y, wave > 0.75 ? 1.35 : 0.9, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        function renderSplashFrame(elapsed) {
            authSplashLastElapsed = elapsed;
            const bgCanvas = document.getElementById('authSplashBgCanvas');
            const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const isLight = document.body.classList.contains('theme-warm-sand');
            drawSplashDotField(bgCanvas, elapsed, reducedMotion, isLight);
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
                if (now - lastFrame < 1000 / 30) return;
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
            const fallbacks = { normahub: 'Norma', openai: 'OpenAI', gemini: 'Gemini', deepseek: 'DeepSeek', openrouter: 'OpenRouter' };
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
                        ? t('Это не ключ Norma (nr_hub_…). Похоже на ключ {provider} — подключите его как отдельного провайдера.', { provider: providerLabel })
                        : ('Это не ключ Norma (nr_hub_…). Похоже на ключ ' + providerLabel + ' — подключите его как отдельного провайдера.');
                    setSplashKeyMismatch(errText, suggested, rawValue);
                } else {
                    const errText = typeof t === 'function'
                        ? t('Ключ Norma начинается с nr_hub_. Для другого провайдера выберите его в Настройках.')
                        : 'Ключ Norma начинается с nr_hub_. Для другого провайдера выберите его в Настройках.';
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

        function initAuthSplash() {
            const splash = document.getElementById('authSplash');
            if (!splash) return;
            document.getElementById('authSignInBtn')?.addEventListener('click', startNormahubSignIn);
            document.getElementById('authToggleKeyBtn')?.addEventListener('click', toggleManualKeyBox);
            document.getElementById('authSplashEyeBtn')?.addEventListener('click', toggleSplashKeyVisibility);
            document.getElementById('authSplashSaveBtn')?.addEventListener('click', submitSplashApiKey);
            document.getElementById('authOtherProviderBtn')?.addEventListener('click', openOtherProvidersSettings);
            document.getElementById('authContinueGuestBtn')?.addEventListener('click', () => continueWithoutAuth(false));
            document.getElementById('authMasterGuideBtn')?.addEventListener('click', () => {
                continueWithoutAuth(true);
                if (typeof selectSubTool === 'function') {
                    selectSubTool('guide', { returnTo: 'ai-overview' });
                }
                if (typeof openMasterGuideStep === 'function') {
                    openMasterGuideStep(1);
                }
            });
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
                if (isAuthSplashActive()) renderSplashFrame(authSplashLastElapsed);
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    stopAuthSplashLoop();
                } else if (isAuthSplashActive()) {
                    startAuthSplashLoop();
                }
            });
            if (typeof MutationObserver === 'function') {
                new MutationObserver(() => {
                    if (isAuthSplashActive()) renderSplashFrame(authSplashLastElapsed);
                }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
            }
            syncAuthSplashVisibility();
        }
    `;
}

export function authSplashScript(initialHasKey: boolean): string {
    return `let authSplashHasKey = ${initialHasKey ? 'true' : 'false'};\n${authSplashRuntimeScript()}`;
}
