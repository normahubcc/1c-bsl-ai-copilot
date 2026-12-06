/** Interactive 5-step plain-language onboarding guide for 1C developers, analysts, and teams. */

export function masterGuideStyles(): string {
    return `.guide-head-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.guide-stepper{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin:8px 0}.guide-step-pill{border:1px solid var(--border-color);background:var(--bg-sub);color:var(--text-secondary);border-radius:var(--radius-sm);padding:5px 3px;font-size:var(--fs-xs);font-weight:600;cursor:pointer;text-align:center;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.guide-step-pill.active{background:var(--btn-primary);border-color:var(--btn-primary);color:var(--btn-primary-text)}.guide-panel-title{font-size:var(--fs-md);font-weight:700;color:var(--text-main);margin:0 0 5px}.guide-fact{font-size:var(--fs-sm);color:var(--text-secondary);line-height:1.4;margin:0 0 6px}.guide-fact strong{color:var(--text-main)}.guide-nav-row{display:flex;justify-content:space-between;gap:8px;margin-top:10px;padding-top:8px;border-top:1px solid var(--border-light)}.guide-demo-title{font-size:var(--fs-xs);font-weight:700;color:var(--accent-text);margin:8px 0 4px}`;
}

export function masterGuideMarkup(): string {
    return `
    <div id="tab-guide" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="guide-head-row">
                    <div class="card-title"><span data-i18n="Пошаговый Мастер-гайд">Пошаговый Мастер-гайд</span></div>
                    <span id="guideStepCounter" class="badge badge-ok">Шаг 1 из 5</span>
                </div>
                <div class="card-desc"><span data-i18n="5 шагов: 1–3 локально, 4 — ИИ и DLP, 5 — Конфигуратор.">5 шагов: 1–3 локально, 4 — ИИ и DLP, 5 — Конфигуратор.</span></div>

                <div id="guideStepper" class="guide-stepper" role="tablist" aria-label="Пошаговый Мастер-гайд" data-i18n-aria-label="Пошаговый Мастер-гайд">
                    <button type="button" class="guide-step-pill active" data-action="guideGoStep" data-step="1" aria-selected="true"><span data-i18n="1. Код">1. Код</span></button>
                    <button type="button" class="guide-step-pill" data-action="guideGoStep" data-step="2" aria-selected="false"><span data-i18n="2. Запросы">2. Запросы</span></button>
                    <button type="button" class="guide-step-pill" data-action="guideGoStep" data-step="3" aria-selected="false"><span data-i18n="3. Проект">3. Проект</span></button>
                    <button type="button" class="guide-step-pill" data-action="guideGoStep" data-step="4" aria-selected="false"><span data-i18n="4. ИИ и DLP">4. ИИ и DLP</span></button>
                    <button type="button" class="guide-step-pill" data-action="guideGoStep" data-step="5" aria-selected="false"><span data-i18n="5. 1С и Тесты">5. 1С и Тесты</span></button>
                </div>

                <div id="guideStepPanel">
                    <h3 id="guideStepTitle" class="guide-panel-title"></h3>
                    <p class="guide-fact"><strong data-i18n="Что это даёт:">Что это даёт:</strong> <span id="guideStepWhat"></span></p>
                    <p class="guide-fact"><strong data-i18n="Куда нажать:">Куда нажать:</strong> <span id="guideStepHow"></span></p>
                    <div class="btn-group">
                        <button id="btnGuideDemoAction" type="button" data-action="guideRunDemo" data-demo="audit"><span id="guideDemoActionLabel"></span></button>
                        <button id="btnGuideJumpAction" class="secondary" type="button" data-action="guideJumpTool"><span id="guideJumpActionLabel"></span></button>
                    </div>
                </div>

                <div id="guideDemoCard" class="is-hidden" aria-live="polite">
                    <div id="guideDemoTitle" class="guide-demo-title"></div>
                    <pre id="guideDemoOutput" class="code-box"></pre>
                </div>

                <div class="guide-nav-row">
                    <button id="btnGuidePrev" class="secondary sm" type="button" data-action="guidePrevStep" disabled><span data-i18n="Назад">Назад</span></button>
                    <button id="btnGuideNext" class="sm" type="button" data-action="guideNextStep"><span data-i18n="Следующий шаг">Следующий шаг</span></button>
                </div>
            </section>
        </div>
    </div>`;
}

export function masterGuideScript(): string {
    return `
        const guideSteps = [
            ['1. Проверка кода без интернета', 'Находит запросы в цикле, блокировки и ошибки форм.', 'Откройте .bsl или нажмите пример ниже.', 'audit', 'Проверить пример кода', 'audit', 'Открыть Аудит ИТС'],
            ['2. Быстрые запросы (ВТ) и СКД', 'Переводит JOIN на ВТ и собирает XML СКД.', 'Вставьте запрос в «Пакет запроса» или запустите пример.', 'refactor', 'Показать перевод на ВТ', 'queries-refactor', 'Пакет запроса'],
            ['3. Сканер конфигурации 1С', 'Читает справочники, документы, регистры и Form.xml.', 'Нажмите скан ниже или введите @ в задаче ИИ.', 'scan', 'Просканировать проект', 'metadata', 'Метаданные проекта'],
            ['4. ИИ-помощник и защита (DLP)', 'Пишет код; пароли и ИНН скрывает до отправки.', 'Проверьте DLP ниже или задайте ключ в Настройках.', 'dlp', 'Проверить защиту DLP', 'settings', 'Настройки'],
            ['5. Конфигуратор 1С, CFE и Тесты', 'Sidecar ловит // запрос:, // ии:, // yaxunit: и EPF.', 'Откройте интеграцию ниже или перейдите в ИИ-Пилот.', '', '', 'sidecar', 'Sidecar и Конфигуратор'],
        ];
        let currentGuideStep = 1;
        function openMasterGuideStep(stepNum) {
            const clamped = Math.min(5, Math.max(1, Number(stepNum) || 1));
            currentGuideStep = clamped;
            const step = guideSteps[clamped - 1];
            document.querySelectorAll('#guideStepper [data-step]').forEach(btn => {
                const active = Number(btn.dataset.step) === clamped;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', active ? 'true' : 'false');
            });
            const counter = $('guideStepCounter');
            if (counter) setLocalizedText(counter, 'Шаг {step} из 5', { step: clamped });
            setLocalizedText('guideStepTitle', step[0]);
            setLocalizedText('guideStepWhat', step[1]);
            setLocalizedText('guideStepHow', step[2]);
            const demoBtn = $('btnGuideDemoAction');
            const jumpBtn = $('btnGuideJumpAction');
            if (demoBtn) {
                demoBtn.classList.toggle('is-hidden', !step[3]);
                if (step[3]) {
                    demoBtn.dataset.demo = step[3];
                    setLocalizedText('guideDemoActionLabel', step[4]);
                }
            }
            if (jumpBtn) {
                jumpBtn.dataset.jumpTool = step[5];
                setLocalizedText('guideJumpActionLabel', step[6]);
            }
            const prevBtn = $('btnGuidePrev');
            const nextBtn = $('btnGuideNext');
            if (prevBtn) prevBtn.disabled = clamped <= 1;
            if (nextBtn) nextBtn.disabled = clamped >= 5;
        }
        function showGuideDemoResult(titleKey, text) {
            const card = $('guideDemoCard');
            const titleEl = $('guideDemoTitle');
            const outEl = $('guideDemoOutput');
            if (!card || !outEl) return;
            if (titleEl) setLocalizedText(titleEl, titleKey || 'Результат примера');
            outEl.textContent = text || '';
            card.classList.remove('is-hidden');
        }
    `;
}
