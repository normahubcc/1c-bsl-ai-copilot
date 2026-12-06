import * as fs from 'fs';
import * as path from 'path';
import { CommonModuleFlags, ConfigurationMetadata, METADATA_KINDS, MetadataField, MetadataKind, MetadataObject } from './types';
import { projectContextEpoch } from './entities/project-context/model/contextEpoch';
import { exportedSignatures } from './shared/bsl/moduleContext';
import { isPathIgnoredForAi } from './shared/security/ignorePolicy';
import { formatRelevantMetadataForPrompt, MetadataRagQuery, selectRelevantMetadata } from './features/project-context/metadataRag';
import { sha256Text } from './shared/lib/sha256';

const MAX_XML_BYTES = 16 * 1024 * 1024;
const MAX_JSON_BYTES = 32 * 1024 * 1024;
const MAX_BSL_MODULE_BYTES = 4 * 1024 * 1024;
const ASYNC_SCAN_CONCURRENCY = 24;

const FOLDER_TO_KIND: Readonly<Record<string, MetadataKind>> = {
    catalogs: 'Справочник',
    'справочники': 'Справочник',
    documents: 'Документ',
    'документы': 'Документ',
    accumulationregisters: 'РегистрНакопления',
    'регистрынакопления': 'РегистрНакопления',
    informationregisters: 'РегистрСведений',
    'регистрысведений': 'РегистрСведений',
    accountingregisters: 'РегистрБухгалтерии',
    'регистрыбухгалтерии': 'РегистрБухгалтерии',
    calculationregisters: 'РегистрРасчета',
    'регистрырасчета': 'РегистрРасчета',
    chartsofaccounts: 'ПланСчетов',
    'планысчетов': 'ПланСчетов',
    chartsofcharacteristictypes: 'ПланВидовХарактеристик',
    'планывидовхарактеристик': 'ПланВидовХарактеристик',
    chartsofcalculationtypes: 'ПланВидовРасчета',
    'планывидоврасчета': 'ПланВидовРасчета',
    exchangeplans: 'ПланОбмена',
    'планыобмена': 'ПланОбмена',
    enums: 'Перечисление',
    'перечисления': 'Перечисление',
    commonmodules: 'ОбщийМодуль',
    'общиемодули': 'ОбщийМодуль',
    definedtypes: 'ОпределяемыйТип',
    'определяемыетипы': 'ОпределяемыйТип',
    constants: 'Константа',
    'константы': 'Константа',
    reports: 'Отчет',
    'отчеты': 'Отчет',
    dataprocessors: 'Обработка',
    'обработки': 'Обработка',
    documentjournals: 'ЖурналДокументов',
    'журналыдокументов': 'ЖурналДокументов',
    businessprocesses: 'БизнесПроцесс',
    'бизнеспроцессы': 'БизнесПроцесс',
    tasks: 'Задача',
    'задачи': 'Задача',
    httpservices: 'HTTPСервис',
    'httpсервисы': 'HTTPСервис',
    webservices: 'WebСервис',
    'webсервисы': 'WebСервис',
    eventsubscriptions: 'ПодпискаНаСобытие',
    'подпискинасобытия': 'ПодпискаНаСобытие',
    scheduledjobs: 'РегламентноеЗадание',
    'регламентныезадания': 'РегламентноеЗадание',
    commonattributes: 'ОбщийРеквизит',
    'общиереквизиты': 'ОбщийРеквизит',
    functionaloptions: 'ФункциональнаяОпция',
    'функциональныеопции': 'ФункциональнаяОпция',
    roles: 'Роль',
    'роли': 'Роль',
};

const VALID_KINDS_SET = new Set<string>(METADATA_KINDS);

async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    if (items.length === 0) return [];
    const results = new Array<R>(items.length);
    let nextIndex = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (true) {
            const idx = nextIndex++;
            if (idx >= items.length) break;
            results[idx] = await fn(items[idx]);
        }
    });
    await Promise.all(workers);
    return results;
}

/**
 * Scans workspace for 1C:Enterprise configuration files (XML dump, CFE extensions, EDT .mdo, or metadata.json)
 * to feed the LLM with real business entity names instead of hallucinations.
 *
 * Provides non-blocking async scanning, Path-Jail isolation, epoch-bound invalidation,
 * concurrent scan coalescing, and Targeted RAG formatting.
 */
export class MetadataScanner {
    private static cache = new Map<string, { revision: string; epoch: string; metadata: ConfigurationMetadata }>();
    private static inFlight = new Map<string, Promise<ConfigurationMetadata>>();
    private static clearGeneration = 0;
    private static cachedRefs = new WeakSet<ConfigurationMetadata>();
    private static formattedPromptCache = new WeakMap<ConfigurationMetadata, string>();
    private static diskCacheDir: string | undefined;

    /** Configure persistent disk metadata cache directory (e.g. VS Code `globalStorageUri.fsPath`). */
    public static setDiskCacheDirectory(dirPath?: string): void {
        if (!dirPath || !dirPath.trim()) {
            this.diskCacheDir = undefined;
            return;
        }
        this.assertSafePathInput(dirPath);
        this.diskCacheDir = path.resolve(dirPath.trim());
    }

    private static diskCacheFileForRoot(realRoot: string): string | undefined {
        if (!this.diskCacheDir || !realRoot) return undefined;
        return path.join(this.diskCacheDir, `${sha256Text(realRoot)}.json`);
    }

    private static readDiskCache(realRoot: string, revision: string, epoch: string): ConfigurationMetadata | undefined {
        const cacheFile = this.diskCacheFileForRoot(realRoot);
        if (!cacheFile) return undefined;
        try {
            const lstat = fs.lstatSync(cacheFile);
            if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size > MAX_JSON_BYTES) return undefined;
            const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
            if (
                !parsed || typeof parsed !== 'object'
                || parsed.schemaVersion !== 1
                || parsed.realRoot !== realRoot
                || parsed.revision !== revision
                || parsed.epoch !== epoch
                || !parsed.metadata || typeof parsed.metadata !== 'object'
                || !Array.isArray(parsed.metadata.objects)
            ) {
                return undefined;
            }
            return this.freezeAndTrack({
                name: String(parsed.metadata.name || 'Конфигурация 1С'),
                version: String(parsed.metadata.version || ''),
                objects: parsed.metadata.objects as MetadataObject[],
                isDemoFallback: false,
                sourcePath: realRoot,
            });
        } catch {
            return undefined;
        }
    }

    private static writeDiskCache(realRoot: string, revision: string, epoch: string, metadata: ConfigurationMetadata): void {
        const cacheFile = this.diskCacheFileForRoot(realRoot);
        if (!cacheFile || metadata.isDemoFallback) return;
        try {
            fs.mkdirSync(this.diskCacheDir!, { recursive: true, mode: 0o700 });
            const tmpFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
            const payload = JSON.stringify({
                schemaVersion: 1,
                realRoot,
                revision,
                epoch,
                savedAt: Date.now(),
                metadata: {
                    name: metadata.name,
                    version: metadata.version,
                    objects: metadata.objects,
                },
            });
            fs.writeFileSync(tmpFile, payload, { encoding: 'utf8', mode: 0o600 });
            fs.renameSync(tmpFile, cacheFile);
        } catch {
            // Non-fatal: in-memory cache remains active even if storage is read-only.
        }
    }

    private static assertSafePathInput(rawPath: string): void {
        if (rawPath.includes('\0')) {
            throw new Error('Доступ запрещён Path-Jail: путь содержит недопустимый нулевой символ.');
        }
        const trimmed = rawPath.trim();
        if (/^(?:\\\\|\/\/)/.test(trimmed)) {
            throw new Error('Доступ запрещён Path-Jail: сетевые UNC-пути заблокированы.');
        }
    }

    private static isPathInside(parentReal: string, childReal: string): boolean {
        const rel = path.relative(parentReal, childReal);
        return rel === '' || (
            !path.isAbsolute(rel)
            && rel !== '..'
            && !rel.startsWith('..' + path.sep)
            && !rel.startsWith('../')
            && !rel.startsWith('..\\')
        );
    }

    private static realpathNativeSync(targetPath: string): string {
        return typeof fs.realpathSync.native === 'function'
            ? fs.realpathSync.native(targetPath)
            : fs.realpathSync(targetPath);
    }

    private static resolveClosestRealPath(targetPath: string): string {
        let current = path.resolve(targetPath);
        const missingSegments: string[] = [];
        while (true) {
            try {
                fs.lstatSync(current);
                const realExisting = this.realpathNativeSync(current);
                return missingSegments.length > 0
                    ? path.join(realExisting, ...missingSegments.reverse())
                    : realExisting;
            } catch {
                const parent = path.dirname(current);
                if (parent === current) {
                    return targetPath;
                }
                missingSegments.push(path.basename(current));
                current = parent;
            }
        }
    }

    private static resolveJailedRoot(rootPath: string): { realRoot: string; exists: boolean } {
        if (!rootPath || !rootPath.trim()) {
            return { realRoot: '', exists: false };
        }
        this.assertSafePathInput(rootPath);
        const resolved = path.resolve(rootPath);

        const allowedEnv = process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim();
        if (allowedEnv) {
            this.assertSafePathInput(allowedEnv);
            const allowedResolved = path.resolve(allowedEnv);
            let allowedReal: string;
            try {
                fs.lstatSync(allowedResolved);
                allowedReal = this.realpathNativeSync(allowedResolved);
            } catch {
                throw new Error('Доступ запрещён Path-Jail: MCP_ALLOWED_WORKSPACE_ROOT недоступен.');
            }
            let candidateReal: string;
            try {
                fs.lstatSync(resolved);
                candidateReal = this.realpathNativeSync(resolved);
            } catch {
                candidateReal = this.resolveClosestRealPath(resolved);
            }
            if (!this.isPathInside(allowedReal, candidateReal)) {
                throw new Error('Доступ запрещён Path-Jail: путь находится за пределами MCP_ALLOWED_WORKSPACE_ROOT.');
            }
        }

        let rootLstat: fs.Stats;
        try {
            rootLstat = fs.lstatSync(resolved);
        } catch {
            return { realRoot: resolved, exists: false };
        }

        const realRoot = this.realpathNativeSync(resolved);
        const targetStats = rootLstat.isSymbolicLink() ? fs.lstatSync(realRoot) : rootLstat;
        if (!targetStats.isDirectory()) {
            return { realRoot, exists: false };
        }
        return { realRoot, exists: true };
    }

    private static safeStatInJail(candidatePath: string, realRoot: string): { realPath: string; stats: fs.Stats } | null {
        try {
            const lstat = fs.lstatSync(candidatePath);
            const realPath = this.realpathNativeSync(candidatePath);
            if (!this.isPathInside(realRoot, realPath)) {
                return null;
            }
            const stats = lstat.isSymbolicLink() ? fs.lstatSync(realPath) : lstat;
            return { realPath, stats };
        } catch {
            return null;
        }
    }

    private static async safeStatInJailAsync(candidatePath: string, realRoot: string): Promise<{ realPath: string; stats: fs.Stats } | null> {
        try {
            const lstat = await fs.promises.lstat(candidatePath);
            const realPath = await fs.promises.realpath(candidatePath);
            if (!this.isPathInside(realRoot, realPath)) {
                return null;
            }
            const stats = lstat.isSymbolicLink() ? await fs.promises.lstat(realPath) : lstat;
            return { realPath, stats };
        } catch {
            return null;
        }
    }

    private static sourceRevisionForRealRoot(realRoot: string): string {
        const fileCandidates = [
            'metadata.json',
            'Configuration.xml',
            'src/cf/Configuration.xml',
            'src/Configuration/Configuration.mdo',
            'src/Configuration.mdo',
            'cf/Configuration.xml',
        ];
        const fileParts = fileCandidates.map(relative => {
            const entry = this.safeStatInJail(path.join(realRoot, relative), realRoot);
            if (!entry || !entry.stats.isFile()) return `${relative}:missing`;
            return `${relative}:${entry.stats.mtimeMs}:${entry.stats.size}`;
        });
        const dirBase = ['src/cf', 'cf', 'src', ''].find(sub => {
            const p = sub ? path.join(realRoot, sub) : realRoot;
            return ['Catalogs', 'Documents', 'CommonModules', 'Enums'].some(k => {
                const e = this.safeStatInJail(path.join(p, k), realRoot);
                return Boolean(e && e.stats.isDirectory());
            });
        });
        if (dirBase !== undefined) {
            for (const subFolder of ['Catalogs', 'Documents', 'CommonModules', 'AccumulationRegisters', 'InformationRegisters', 'AccountingRegisters', 'DefinedTypes']) {
                const rel = dirBase ? path.join(dirBase, subFolder) : subFolder;
                const entry = this.safeStatInJail(path.join(realRoot, rel), realRoot);
                if (entry && entry.stats.isDirectory()) {
                    fileParts.push(`${subFolder}:${entry.stats.mtimeMs}`);
                }
            }
        }
        return fileParts.join('|');
    }

    private static freezeAndTrack(metadata: ConfigurationMetadata): ConfigurationMetadata {
        Object.freeze(metadata.objects);
        const frozen = Object.freeze(metadata);
        this.cachedRefs.add(frozen);
        return frozen;
    }

    public static sourceRevision(rootPath: string): string {
        if (!rootPath) return '';
        try {
            const resolved = this.resolveJailedRoot(rootPath);
            if (!resolved.exists || !resolved.realRoot) return '';
            return this.sourceRevisionForRealRoot(resolved.realRoot);
        } catch {
            return '';
        }
    }

    public static classifyWatchedPath(filePath: string): 'ignore' | 'metadata-schema' | 'common-module-bsl' {
        const norm = filePath.replace(/\\/g, '/').toLowerCase();
        if (
            norm.includes('/node_modules/')
            || norm.includes('/.git/')
            || norm.includes('/forms/')
            || norm.includes('/формы/')
            || norm.includes('/templates/')
            || norm.includes('/макеты/')
            || norm.includes('/help/')
            || norm.includes('/справка/')
            || norm.includes('/commands/')
            || norm.endsWith('/configdumpinfo.xml')
            || norm.endsWith('/rights.xml')
            || norm.endsWith('/rights.rights')
            || norm.endsWith('/commandinterface.xml')
            || norm.endsWith('/form.xml')
            || norm.endsWith('/form.form')
            || norm.endsWith('/help.html')
        ) {
            return 'ignore';
        }
        if (/(?:\/commonmodules\/|\/общиемодули\/)[^/]+\/(?:ext\/)?module\.bsl$/i.test(norm)) {
            return 'common-module-bsl';
        }
        if (norm.endsWith('/metadata.json') || norm.endsWith('.xml') || norm.endsWith('.mdo')) {
            return 'metadata-schema';
        }
        return 'ignore';
    }

    public static invalidatePath(rootPath: string | undefined, filePath: string): boolean {
        if (this.classifyWatchedPath(filePath) === 'ignore') {
            return false;
        }
        this.clearCache(rootPath);
        return true;
    }

    public static async scanWorkspace(rootPath: string): Promise<ConfigurationMetadata> {
        const { realRoot, exists } = this.resolveJailedRoot(rootPath);

        const revision = exists && realRoot ? this.sourceRevisionForRealRoot(realRoot) : '';
        const epoch = realRoot
            ? `${projectContextEpoch(realRoot)}|${projectContextEpoch(path.resolve(rootPath))}`
            : '';
        const cached = this.cache.get(realRoot);
        if (cached && cached.revision === revision && cached.epoch === epoch) {
            return cached.metadata;
        }
        this.cache.delete(realRoot);

        if (realRoot && exists && revision) {
            const diskCached = this.readDiskCache(realRoot, revision, epoch);
            if (diskCached) {
                this.cache.set(realRoot, { revision, epoch, metadata: diskCached });
                return diskCached;
            }
        }

        const inFlightKey = `${realRoot}|${revision}|${epoch}`;
        const existingScan = this.inFlight.get(inFlightKey);
        if (existingScan) {
            return existingScan;
        }

        const generation = this.clearGeneration;
        const scanPromise = (async (): Promise<ConfigurationMetadata> => {
            const objects: MetadataObject[] = [];
            let configName = 'Конфигурация 1С';
            const configVersion = '';

            if (realRoot && exists) {
                const jsonEntry = await this.safeStatInJailAsync(path.join(realRoot, 'metadata.json'), realRoot);
                if (jsonEntry && jsonEntry.stats.isFile()) {
                    const imported = this.freezeAndTrack(
                        await this.readJsonMetadataAsync(jsonEntry.realPath, realRoot, jsonEntry.stats.size)
                    );
                    if (this.clearGeneration === generation) {
                        this.cache.set(realRoot, { revision, epoch, metadata: imported });
                    }
                    return imported;
                }

                const configNameDetected = await this.detectConfigurationNameAsync(realRoot);
                if (configNameDetected) {
                    configName = configNameDetected;
                }

                const candidates = [
                    path.join(realRoot, 'src', 'cf'),
                    path.join(realRoot, 'src'),
                    path.join(realRoot, 'cf'),
                    realRoot,
                ];
                const visitedDirs = new Set<string>();
                const seenKeys = new Set<string>();

                for (const dir of candidates) {
                    const dirEntry = await this.safeStatInJailAsync(dir, realRoot);
                    if (dirEntry && dirEntry.stats.isDirectory()) {
                        await this.findMetadataInDirAsync(dirEntry.realPath, realRoot, objects, visitedDirs, seenKeys);
                    }
                }

                // Scan CFE extension directories when present
                const cfeRoots = [
                    path.join(realRoot, 'src', 'cfe'),
                    path.join(realRoot, 'cfe'),
                    path.join(realRoot, 'Extensions'),
                    path.join(realRoot, 'Расширения'),
                ];
                for (const cfeContainer of cfeRoots) {
                    const cfeContainerEntry = await this.safeStatInJailAsync(cfeContainer, realRoot);
                    if (!cfeContainerEntry || !cfeContainerEntry.stats.isDirectory()) continue;
                    try {
                        const extDirs = await fs.promises.readdir(cfeContainerEntry.realPath);
                        for (const extName of extDirs) {
                            const extEntry = await this.safeStatInJailAsync(path.join(cfeContainerEntry.realPath, extName), realRoot);
                            if (extEntry && extEntry.stats.isDirectory()) {
                                await this.findMetadataInDirAsync(extEntry.realPath, realRoot, objects, visitedDirs, seenKeys, extName);
                            }
                        }
                    } catch {
                        // Ignore unreadable CFE container
                    }
                }
            }

            const result = this.freezeAndTrack({
                name: configName,
                version: configVersion,
                objects,
                isDemoFallback: false,
                sourcePath: realRoot
            });

            if (this.clearGeneration === generation) {
                this.cache.set(realRoot, { revision, epoch, metadata: result });
                if (realRoot && exists && result.objects.length > 0) {
                    this.writeDiskCache(realRoot, revision, epoch, result);
                }
            }
            return result;
        })();

        this.inFlight.set(inFlightKey, scanPromise);
        try {
            return await scanPromise;
        } finally {
            if (this.inFlight.get(inFlightKey) === scanPromise) {
                this.inFlight.delete(inFlightKey);
            }
        }
    }

    private static normalizeFieldRole(raw: unknown): MetadataField['role'] | undefined {
        if (typeof raw !== 'string') return undefined;
        switch (raw.trim().toLowerCase()) {
            case 'attribute':
            case 'реквизит':
                return 'attribute';
            case 'dimension':
            case 'измерение':
                return 'dimension';
            case 'resource':
            case 'ресурс':
                return 'resource';
            case 'accountingflag':
            case 'признакучета':
                return 'accountingFlag';
            case 'extdimensionaccountingflag':
            case 'признакучетасубконто':
                return 'extDimensionAccountingFlag';
            default:
                return undefined;
        }
    }

    private static async readJsonMetadataAsync(file: string, root: string, sizeBytes?: number): Promise<ConfigurationMetadata> {
        const fileSize = sizeBytes ?? (await fs.promises.lstat(file)).size;
        if (fileSize > MAX_JSON_BYTES) throw new Error('metadata.json превышает 32 МБ. Разделите выгрузку.');
        const rawText = await fs.promises.readFile(file, 'utf8');
        let input: any;
        try { input = JSON.parse(rawText.replace(/^\uFEFF/, '')); }
        catch { throw new Error('metadata.json: неверный JSON. Исправьте файл и повторите сканирование.'); }
        if (!input || !Array.isArray(input.objects)) throw new Error('metadata.json должен содержать массив objects.');
        const validName = (v: unknown): v is string => typeof v === 'string' && /^[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*$/.test(v);
        const fields = (list: unknown) => {
            if (list === undefined) return undefined;
            if (!Array.isArray(list) || list.some(f => !f || !validName(f.name))) throw new Error('metadata.json: некорректное имя поля.');
            return list.map(f => ({
                name: f.name,
                type: typeof f.type === 'string' ? f.type.slice(0, 200) : undefined,
                role: this.normalizeFieldRole(f.role),
                ...(f.indexing === 'Index' || f.indexing === 'IndexWithAdditionalOrder' ? { indexing: f.indexing } : {}),
            }));
        };
        const seen = new Set<string>();
        const objects: MetadataObject[] = input.objects.map((o: any) => {
            if (!o || !VALID_KINDS_SET.has(o.kind) || !validName(o.name)) throw new Error('metadata.json: неизвестный вид объекта или некорректное имя.');
            const extKey = typeof o.extensionName === 'string' && o.extensionName ? `${o.extensionName}:` : '';
            const key = `${extKey}${o.kind}.${o.name}`.toLowerCase();
            if (seen.has(key)) throw new Error(`metadata.json: повтор объекта ${o.name}.`);
            seen.add(key);
            if (o.tabularSections !== undefined && !Array.isArray(o.tabularSections)) throw new Error('metadata.json: tabularSections должен быть массивом.');
            return {
                kind: o.kind,
                name: o.name,
                registerType: ['Остатки', 'Обороты'].includes(o.registerType) ? o.registerType : undefined,
                ...(typeof o.periodicity === 'string' ? { periodicity: o.periodicity.slice(0, 60) } : {}),
                ...(typeof o.writeMode === 'string' ? { writeMode: o.writeMode.slice(0, 60) } : {}),
                ...(typeof o.definedType === 'string' ? { definedType: o.definedType.slice(0, 200) } : {}),
                ...(typeof o.eventHandler === 'string' ? { eventHandler: o.eventHandler.slice(0, 200) } : {}),
                ...(Array.isArray(o.enumValues) ? { enumValues: o.enumValues.filter((v: unknown) => typeof v === 'string').slice(0, 60) } : {}),
                ...(Array.isArray(o.exportedMethods) ? { exportedMethods: o.exportedMethods.filter((v: unknown) => typeof v === 'string').slice(0, 60) } : {}),
                ...(o.moduleFlags && typeof o.moduleFlags === 'object' ? { moduleFlags: o.moduleFlags } : {}),
                ...(o.belonging === 'Native' || o.belonging === 'Adopted' ? { belonging: o.belonging } : {}),
                ...(typeof o.extensionName === 'string' && o.extensionName ? { extensionName: o.extensionName.slice(0, 120) } : {}),
                synonym: typeof o.synonym === 'string' ? o.synonym.slice(0, 200) : undefined,
                fields: fields(o.fields),
                tabularSections: o.tabularSections?.map((t: any) => {
                    if (!t || !validName(t.name)) throw new Error('metadata.json: некорректная табличная часть.');
                    return { name: t.name, fields: fields(t.fields) || [] };
                })
            };
        });
        return { name: typeof input.name === 'string' ? input.name.slice(0, 200) : 'Конфигурация 1С', version: typeof input.version === 'string' ? input.version : undefined, objects, sourcePath: root, isDemoFallback: false };
    }

    private static async detectConfigurationNameAsync(realRoot: string): Promise<string | null> {
        const possibleConfigFiles = [
            path.join(realRoot, 'Configuration.xml'),
            path.join(realRoot, 'src', 'cf', 'Configuration.xml'),
            path.join(realRoot, 'src', 'Configuration', 'Configuration.mdo'),
            path.join(realRoot, 'src', 'Configuration.mdo'),
            path.join(realRoot, 'cf', 'Configuration.xml')
        ];

        for (const filePath of possibleConfigFiles) {
            const entry = await this.safeStatInJailAsync(filePath, realRoot);
            if (entry && entry.stats.isFile() && entry.stats.size <= MAX_JSON_BYTES) {
                let fh: fs.promises.FileHandle | undefined;
                try {
                    fh = await fs.promises.open(entry.realPath, 'r');
                    const head = Buffer.alloc(8192);
                    const { bytesRead } = await fh.read(head, 0, head.length, 0);
                    const content = head.toString('utf-8', 0, bytesRead).slice(0, 5000);
                    const match = content.match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i);
                    if (match && match[1]) {
                        return match[1].trim();
                    }
                } catch {
                    // Ignore unreadable config descriptor
                } finally {
                    await fh?.close().catch(() => {});
                }
            }
        }
        return null;
    }

    private static async findMetadataInDirAsync(
        dir: string,
        realRoot: string,
        result: MetadataObject[],
        visitedDirs: Set<string>,
        seenKeys: Set<string>,
        extensionName?: string
    ): Promise<void> {
        if (visitedDirs.has(dir)) return;
        visitedDirs.add(dir);
        try {
            const files = await fs.promises.readdir(dir);
            for (const file of files) {
                const kind = FOLDER_TO_KIND[file.toLowerCase()];
                if (!kind) continue;
                const fullPath = path.join(dir, file);
                const entry = await this.safeStatInJailAsync(fullPath, realRoot);
                if (entry && entry.stats.isDirectory()) {
                    await this.extractObjectsFromFolderAsync(entry.realPath, realRoot, kind, result, seenKeys, extensionName);
                }
            }
        } catch {
            // Ignore unreadable directory
        }
    }

    private static async extractObjectsFromFolderAsync(
        folder: string,
        realRoot: string,
        kind: MetadataKind,
        result: MetadataObject[],
        seenKeys: Set<string>,
        extensionName?: string
    ): Promise<void> {
        try {
            const items = await fs.promises.readdir(folder);
            const itemNamesLower = new Set(items.map(name => name.toLowerCase()));
            const resolvedItems = await mapWithConcurrency(items, ASYNC_SCAN_CONCURRENCY, async (item): Promise<MetadataObject | null> => {
                const lowerItem = item.toLowerCase();
                if (!lowerItem.endsWith('.xml') && !lowerItem.endsWith('.mdo')
                    && (itemNamesLower.has(`${lowerItem}.xml`) || itemNamesLower.has(`${lowerItem}.mdo`))) {
                    // Configurator XML dumps place <ObjectName>.xml alongside sibling directory <ObjectName>/.
                    // Let the sibling .xml/.mdo entry claim seenKeys deterministically so schema isn't raced.
                    return null;
                }
                const itemPath = path.join(folder, item);
                const itemEntry = await this.safeStatInJailAsync(itemPath, realRoot);
                if (!itemEntry) return null;

                let cleanName = '';
                let xmlEntry: { realPath: string; stats: fs.Stats } | null = null;
                let objectDirRealPath: string | null = null;

                if (itemEntry.stats.isFile() && (item.endsWith('.xml') || item.endsWith('.mdo'))) {
                    cleanName = item.replace(/\.(xml|mdo)$/i, '');
                    xmlEntry = itemEntry;
                } else if (itemEntry.stats.isDirectory()) {
                    cleanName = item;
                    objectDirRealPath = itemEntry.realPath;
                    const candidateXml = await this.safeStatInJailAsync(path.join(itemEntry.realPath, `${item}.xml`), realRoot);
                    const candidateMdo = await this.safeStatInJailAsync(path.join(itemEntry.realPath, `${item}.mdo`), realRoot);
                    if (candidateXml && candidateXml.stats.isFile()) {
                        xmlEntry = candidateXml;
                    } else if (candidateMdo && candidateMdo.stats.isFile()) {
                        xmlEntry = candidateMdo;
                    }
                }
                if (!cleanName) return null;

                const objectKey = extensionName ? `${extensionName}:${kind}:${cleanName}` : `${kind}:${cleanName}`;
                if (seenKeys.has(objectKey)) return null;
                seenKeys.add(objectKey);

                const metadataObj: MetadataObject = {
                    kind,
                    name: cleanName,
                    ...(extensionName ? { extensionName } : {}),
                };

                if (xmlEntry && xmlEntry.stats.isFile() && xmlEntry.stats.size <= MAX_XML_BYTES) {
                    try {
                        const content = await fs.promises.readFile(xmlEntry.realPath, 'utf-8');
                        this.enrichMetadataObjectFromXml(metadataObj, content);
                    } catch {
                        // Keep base object even if XML parsing fails
                    }
                }

                if (kind === 'ОбщийМодуль') {
                    const modDir = objectDirRealPath || path.join(folder, cleanName);
                    for (const relMod of [path.join(modDir, 'Ext', 'Module.bsl'), path.join(modDir, 'Module.bsl')]) {
                        const modEntry = await this.safeStatInJailAsync(relMod, realRoot);
                        if (modEntry && modEntry.stats.isFile() && modEntry.stats.size <= MAX_BSL_MODULE_BYTES && !isPathIgnoredForAi(modEntry.realPath, realRoot)) {
                            try {
                                const code = await fs.promises.readFile(modEntry.realPath, 'utf-8');
                                const sigs = exportedSignatures(code, 120);
                                if (sigs.length > 0) metadataObj.exportedMethods = sigs;
                            } catch {
                                // Ignore unreadable module file
                            }
                            break;
                        }
                    }
                }

                return metadataObj;
            });

            for (const obj of resolvedItems) {
                if (obj) result.push(obj);
            }
        } catch {
            // Ignore unreadable metadata folder
        }
    }

    private static parseTypeList(rawXml: string): string | undefined {
        const rawTypeBlock = rawXml.match(/<(?:Type|type)\b[^>]*>([\s\S]*?)<\/(?:Type|type)>/i)?.[1] || '';
        const nestedTypes = [...rawTypeBlock.matchAll(/<(?:v8:Type|v8:TypeSet|types)\b[^>]*>([^<]+)<\/(?:v8:Type|v8:TypeSet|types)>/gi)]
            .map(m => m[1].trim())
            .filter(Boolean);
        const typeCandidates = nestedTypes.length > 0
            ? nestedTypes
            : (rawTypeBlock && !rawTypeBlock.includes('<') ? [rawTypeBlock.trim()] : []);
        return typeCandidates.length > 0 ? [...new Set(typeCandidates)].slice(0, 6).join(', ') : undefined;
    }

    private static enrichMetadataObjectFromXml(obj: MetadataObject, content: string) {
        const parseFields = (xml: string): MetadataField[] =>
            [...xml.matchAll(/<(Attribute|Dimension|Resource|AccountingFlag|ExtDimensionAccountingFlag|attributes|dimensions|resources|accountingFlags|extDimensionAccountingFlags)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
                .map((match): MetadataField | undefined => {
                    const body = match[2];
                    const name = body.match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i)?.[1]?.trim();
                    if (!name) return undefined;
                    const tag = match[1].toLowerCase();
                    const role: MetadataField['role'] = tag.startsWith('dimension')
                        ? 'dimension'
                        : tag.startsWith('resource')
                            ? 'resource'
                            : tag.startsWith('extdimensionaccountingflag')
                                ? 'extDimensionAccountingFlag'
                                : tag.startsWith('accountingflag')
                                    ? 'accountingFlag'
                                    : 'attribute';
                    const indexingRaw = body.match(/<(?:Indexing|indexing)>([^<]+)<\/(?:Indexing|indexing)>/i)?.[1]?.trim();
                    const indexing: MetadataField['indexing'] = indexingRaw === 'IndexWithAdditionalOrder'
                        ? 'IndexWithAdditionalOrder'
                        : indexingRaw === 'Index'
                            ? 'Index'
                            : undefined;
                    const type = this.parseTypeList(body);
                    return {
                        name,
                        role,
                        ...(type ? { type } : {}),
                        ...(indexing ? { indexing } : {}),
                    };
                })
                .filter((field): field is MetadataField => !!field);

        const sections = [...content.matchAll(/<(TabularSection|tabularSections)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
        if (sections.length) {
            obj.tabularSections = sections.map(match => {
                const name = match[2].match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i)?.[1]?.trim() || '';
                return { name, fields: parseFields(match[2]) };
            }).filter(section => !!section.name);
        }

        const withoutSections = content.replace(/<(TabularSection|tabularSections)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
        const parsedFields = parseFields(withoutSections);
        if (parsedFields.length > 0 || obj.tabularSections?.length) {
            obj.fields = parsedFields;
        }

        if (obj.kind === 'Перечисление') {
            const enumValues = [...content.matchAll(/<(?:EnumValue|enumValues)\b[^>]*>[\s\S]*?<(?:Name|name)>([^<]+)<\/(?:Name|name)>/gi)]
                .map(m => m[1].trim())
                .filter(Boolean);
            if (enumValues.length > 0) {
                obj.enumValues = [...new Set(enumValues)].slice(0, 60);
            }
        }

        if (obj.kind === 'ОпределяемыйТип' || obj.kind === 'Константа') {
            const topLevelType = this.parseTypeList(content);
            if (topLevelType) obj.definedType = topLevelType;
        }

        if (obj.kind === 'ОбщийМодуль') {
            const boolFlag = (pattern: RegExp): boolean | undefined => {
                const raw = content.match(pattern)?.[1]?.trim().toLowerCase();
                return raw === 'true' ? true : raw === 'false' ? false : undefined;
            };
            const flags: CommonModuleFlags = {};
            const server = boolFlag(/<(?:Server|server)>([^<]+)<\/(?:Server|server)>/i);
            const client = boolFlag(/<(?:ClientManagedApplication|clientManagedApplication|Client|client)>([^<]+)<\/(?:ClientManagedApplication|clientManagedApplication|Client|client)>/i);
            const serverCall = boolFlag(/<(?:ServerCall|serverCall)>([^<]+)<\/(?:ServerCall|serverCall)>/i);
            const privileged = boolFlag(/<(?:Privileged|privileged)>([^<]+)<\/(?:Privileged|privileged)>/i);
            const globalFlag = boolFlag(/<(?:Global|global)>([^<]+)<\/(?:Global|global)>/i);
            const returnReuse = content.match(/<(?:ReturnValuesReuse|returnValuesReuse)>([^<]+)<\/(?:ReturnValuesReuse|returnValuesReuse)>/i)?.[1]?.trim();
            if (server !== undefined) flags.server = server;
            if (client !== undefined) flags.client = client;
            if (serverCall !== undefined) flags.serverCall = serverCall;
            if (privileged !== undefined) flags.privileged = privileged;
            if (globalFlag !== undefined) flags.global = globalFlag;
            if (returnReuse) flags.returnValuesReuse = returnReuse;
            if (Object.keys(flags).length > 0) obj.moduleFlags = flags;
        }

        if (obj.kind === 'ПодпискаНаСобытие' || obj.kind === 'РегламентноеЗадание') {
            const handler = content.match(/<(?:Handler|handler|MethodName|methodName)>([^<]+)<\/(?:Handler|handler|MethodName|methodName)>/i)?.[1]?.trim();
            if (handler) obj.eventHandler = handler;
        }

        const belonging = content.match(/<(?:ObjectBelonging|objectBelonging)>([^<]+)<\/(?:ObjectBelonging|objectBelonging)>/i)?.[1]?.trim();
        if (belonging && /adopted/i.test(belonging)) {
            obj.belonging = 'Adopted';
        }

        const registerType = content.match(/<(?:RegisterType|registerType)>([^<]+)<\/(?:RegisterType|registerType)>/i)?.[1];
        if (registerType) obj.registerType = /Turnovers|Обороты/i.test(registerType) ? 'Обороты' : /Balance|Остатки/i.test(registerType) ? 'Остатки' : undefined;

        const periodicity = content.match(/<(?:InformationRegisterPeriodicity|periodicity)>([^<]+)<\/(?:InformationRegisterPeriodicity|periodicity)>/i)?.[1]?.trim();
        if (periodicity) obj.periodicity = periodicity;

        const writeMode = content.match(/<(?:WriteMode|writeMode)>([^<]+)<\/(?:WriteMode|writeMode)>/i)?.[1]?.trim();
        if (writeMode) obj.writeMode = writeMode;

        const headerScope = content.split(/<(?:ChildObjects|attributes|dimensions|resources|tabularSections|columns|enumValues|forms|templates|commands)\b/i)[0] || content;
        const synonymTag = headerScope.match(/<Synonym\b[^>]*>([\s\S]*?)<\/Synonym>/i)?.[1] || '';
        const synonym = synonymTag.match(/<v8:content>([^<]+)<\/v8:content>/i)?.[1]
            || headerScope.match(/<synonym\b[^>]*>[\s\S]*?<key>\s*ru\s*<\/key>[\s\S]*?<value>([^<]+)<\/value>/i)?.[1]
            || headerScope.match(/<synonym\b[^>]*>[\s\S]*?<value>([^<]+)<\/value>/i)?.[1];
        if (synonym) obj.synonym = synonym.trim();
    }

    public static selectRelevantObjects(metadata: ConfigurationMetadata, query?: MetadataRagQuery) {
        return selectRelevantMetadata(metadata, query);
    }

    public static formatRelevantForPrompt(metadata: ConfigurationMetadata, query?: MetadataRagQuery, budgetChars = 24000): string {
        return formatRelevantMetadataForPrompt(metadata, query, budgetChars);
    }

    public static formatForPrompt(metadata: ConfigurationMetadata): string {
        if (this.cachedRefs.has(metadata)) {
            const memoized = this.formattedPromptCache.get(metadata);
            if (memoized !== undefined) {
                return memoized;
            }
        }

        let formatted: string;
        if (metadata.isDemoFallback || metadata.objects.length === 0) {
            formatted = '// Метаданные конфигурации недоступны. Имена объектов и полей требуется уточнить у пользователя.';
        } else {
            const header = `// Метаданные конфигурации 1С "${metadata.name.replace(/[\r\n]/g, ' ')}" (${metadata.objects.length} объектов):`;
            const lines: string[] = [header];
            const grouped: Record<string, string[]> = {};

            for (const obj of metadata.objects) {
                if (!grouped[obj.kind]) {
                    grouped[obj.kind] = [];
                }
                let desc = obj.name;
                if (obj.tabularSections && obj.tabularSections.length > 0) {
                    const ts = obj.tabularSections.map(t => `${t.name}[${t.fields.map(f => f.name).join(', ')}]`).join(', ');
                    desc += ` (Табличные части: ${ts})`;
                }
                if (obj.fields?.length) desc += ` (Поля: ${obj.fields.slice(0, 30).map(f => f.name).join(', ')})`;
                if (obj.enumValues?.length) desc += ` (Значения: ${obj.enumValues.slice(0, 20).join(', ')})`;
                if (obj.exportedMethods?.length) desc += ` (Методы: ${obj.exportedMethods.slice(0, 10).join(', ')})`;
                grouped[obj.kind].push(desc);
            }

            for (const [kind, list] of Object.entries(grouped)) {
                lines.push(`// ${kind}: ${list.slice(0, 30).join(', ')}`);
                if (list.length > 30) lines.push(`// Ещё ${list.length - 30} объектов этого вида не включены в контекст.`);
            }

            formatted = lines.join('\n');
        }

        if (this.cachedRefs.has(metadata)) {
            this.formattedPromptCache.set(metadata, formatted);
        }
        return formatted;
    }

    public static clearCache(rootPath?: string) {
        this.clearGeneration += 1;
        if (rootPath) {
            try {
                const normalized = path.resolve(rootPath);
                this.cache.delete(normalized);
                for (const key of this.inFlight.keys()) {
                    if (key.startsWith(`${normalized}|`)) {
                        this.inFlight.delete(key);
                    }
                }
                const real = this.realpathNativeSync(normalized);
                this.cache.delete(real);
                for (const key of this.inFlight.keys()) {
                    if (key.startsWith(`${real}|`)) {
                        this.inFlight.delete(key);
                    }
                }
                for (const candidateRoot of new Set([normalized, real])) {
                    const cacheFile = this.diskCacheFileForRoot(candidateRoot);
                    if (cacheFile && fs.existsSync(cacheFile)) {
                        try { fs.unlinkSync(cacheFile); } catch {}
                    }
                }
            } catch {
                // Ignore invalid/missing paths during cache invalidation.
            }
        } else {
            this.cache.clear();
            this.inFlight.clear();
            if (this.diskCacheDir && fs.existsSync(this.diskCacheDir)) {
                try {
                    for (const name of fs.readdirSync(this.diskCacheDir)) {
                        if (name.endsWith('.json')) {
                            try { fs.unlinkSync(path.join(this.diskCacheDir, name)); } catch {}
                        }
                    }
                } catch {}
            }
        }
    }
}
