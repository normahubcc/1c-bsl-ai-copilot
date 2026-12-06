import { localizeHostMessage, translateText, UiLanguage } from '../../../shared/i18n/translator';
import type { TechLogDiagnosis } from '../../../techLogAnalyzer';

/** Structured local reports are translated; code, raw exception text and identifiers are preserved. */
export function localizePresentation(message: Record<string, any>, language: UiLanguage): Record<string, any> {
    const result = localizeHostMessage(message, language);
    if (language === 'ru' || message.type !== 'techLogResult' || !Array.isArray(message.diagnoses) || !message.diagnoses.length) {
        return result;
    }
    const t = (source: string, parameters?: Record<string, string | number>) =>
        translateText(source, language, parameters);
    const lines = [
        t('## Анализ технологического журнала 1С'),
        '',
        t('Распознано событий: {count}. Найдено проблем: **{findings}**', {
            count: message.count,
            findings: message.diagnoses.length,
        }),
        '',
    ];
    if (message.truncated) {
        lines.unshift(t('Лог превышает 500 КБ. Проанализированы только первые события.'), '');
    }
    (message.diagnoses as TechLogDiagnosis[]).forEach((diagnosis, index) => {
        const badge =
            diagnosis.severity === 'critical'
                ? t('КРИТИЧНО')
                : diagnosis.severity === 'warning'
                    ? t('ВНИМАНИЕ')
                    : t('ИНФО');
        lines.push(
            `### ${index + 1}. [${badge}] ${t(diagnosis.title)}`,
            `- **${t('Категория:')}** ${t(diagnosis.category)}`
        );
        if (diagnosis.affectedModule) {
            const lineSuffix = diagnosis.affectedLine
                ? ` (${t('строка {line}', { line: diagnosis.affectedLine })})`
                : '';
            lines.push(`- **${t('Модуль и строка:')}** ${diagnosis.affectedModule}${lineSuffix}`);
        }
        lines.push(
            `- **${t('Детали:')}** ${
                diagnosis.category === 'Исключение / Ошибка (EXCP)'
                    ? diagnosis.description
                    : t(diagnosis.description)
            }`
        );
        if (diagnosis.metrics.durationSec !== undefined) {
            lines.push(
                `- **${t('Длительность:')}** ${t('{seconds} с', {
                    seconds: diagnosis.metrics.durationSec.toFixed(2),
                })}`
            );
        }
        if (diagnosis.metrics.regions) {
            lines.push(`- **${t('Пространство блокировок:')}** ${diagnosis.metrics.regions}`);
        }
        if (diagnosis.metrics.dbmsTables?.length) {
            lines.push(`- **${t('Таблицы СУБД:')}** \`${diagnosis.metrics.dbmsTables.join(', ')}\``);
        }
        if (diagnosis.metrics.planFindings?.length) {
            lines.push(`- **${t('План запроса СУБД:')}** ${diagnosis.metrics.planFindings.map((f) => t(f)).join(' ')}`);
        }
        lines.push('', `**${t('Что проверить:')}**`, ...diagnosis.recommendations.map((item) => t(item)), '');
    });
    if (typeof message.filesScanned === 'number') {
        const mb = ((message.bytesScanned ?? 0) / (1024 * 1024)).toFixed(2);
        lines.push(`- **${t('Просканировано файлов:')}** ${t('{count} ({mb} МБ)', { count: message.filesScanned, mb })}`);
    }
    const graph = message.lockGraph;
    if (graph && graph.edgesCount > 0 && Array.isArray(graph.rootBlockers)) {
        lines.push(`### ${t('Граф ожиданий блокировок (WaitConnections -> t:connectID)')}`);
        for (const root of graph.rootBlockers.slice(0, 5)) {
            const loc = root.module ? `${root.module}${root.line ? `:${root.line}` : ''}` : t('контекст не зафиксирован');
            lines.push(`- ${t('Корневой держатель `t:connectID={id}`: жертв {victims}, суммарное ожидание `{seconds} сек.` ({loc})', {
                id: root.connectId,
                victims: root.victimCount,
                seconds: Number(root.totalBlockedSec || 0).toFixed(2),
                loc,
            })}`);
        }
        if (Array.isArray(graph.cycles) && graph.cycles.length > 0) {
            lines.push(`- ${t('Циклы взаимных блокировок: {cycles}', { cycles: graph.cycles.join('; ') })}`);
        }
    }
    const top = message.topOffenders;
    if (top && Array.isArray(top.topContexts) && top.topContexts.length > 0) {
        lines.push(`### ${t('Топ контекстов по суммарному времени')}`);
        for (const entry of top.topContexts) {
            lines.push(t('- `{key}`: {count} соб., сумма `{total} сек.` (макс. `{max} сек.`)', {
                key: entry.key,
                count: entry.count,
                total: Number(entry.totalDurationSec || 0).toFixed(2),
                max: Number(entry.maxDurationSec || 0).toFixed(2),
            }));
        }
    }
    if (top && Array.isArray(top.topSql) && top.topSql.length > 0) {
        lines.push(`### ${t('Топ SQL-шаблонов по суммарному времени')}`);
        for (const entry of top.topSql) {
            lines.push(t('- `{key}`: {count} вып., сумма `{total} сек.`', {
                key: entry.key,
                count: entry.count,
                total: Number(entry.totalDurationSec || 0).toFixed(2),
            }));
        }
    }
    result.report = lines.join('\n');
    return result;
}
