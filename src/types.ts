/**
 * 1C:Enterprise BSL AI Copilot Types & Data Contracts
 */

export const METADATA_KINDS = [
    'Справочник',
    'Документ',
    'РегистрНакопления',
    'РегистрСведений',
    'РегистрБухгалтерии',
    'РегистрРасчета',
    'ПланСчетов',
    'ПланВидовХарактеристик',
    'ПланВидовРасчета',
    'ПланОбмена',
    'Перечисление',
    'ОбщийМодуль',
    'ОпределяемыйТип',
    'Константа',
    'Отчет',
    'Обработка',
    'ЖурналДокументов',
    'БизнесПроцесс',
    'Задача',
    'HTTPСервис',
    'WebСервис',
    'ПодпискаНаСобытие',
    'РегламентноеЗадание',
    'ОбщийРеквизит',
    'ФункциональнаяОпция',
    'Роль',
] as const;

export type MetadataKind = (typeof METADATA_KINDS)[number];

export interface MetadataField {
    name: string;
    synonym?: string;
    type?: string;
    role?: 'attribute' | 'dimension' | 'resource' | 'accountingFlag' | 'extDimensionAccountingFlag';
    indexing?: 'Index' | 'IndexWithAdditionalOrder';
}

export interface CommonModuleFlags {
    server?: boolean;
    client?: boolean;
    serverCall?: boolean;
    privileged?: boolean;
    global?: boolean;
    returnValuesReuse?: string;
}

export interface MetadataObject {
    kind: MetadataKind;
    name: string;
    synonym?: string;
    registerType?: 'Остатки' | 'Обороты';
    periodicity?: string;
    writeMode?: string;
    enumValues?: string[];
    definedType?: string;
    moduleFlags?: CommonModuleFlags;
    exportedMethods?: string[];
    eventHandler?: string;
    belonging?: 'Native' | 'Adopted';
    extensionName?: string;
    tabularSections?: {
        name: string;
        fields: MetadataField[];
    }[];
    fields?: MetadataField[];
}

export interface ConfigurationMetadata {
    name: string;
    version?: string;
    objects: MetadataObject[];
    isDemoFallback?: boolean;
    sourcePath?: string;
}

export interface StandardIssue {
    line: number;
    rule: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    suggestion: string;
}

export interface NormaHubBalanceInfo {
    balanceRub: number;
    currency: string;
    status: 'active' | 'insufficient_funds' | 'limit_reached' | 'invalid_key' | 'unauthorized' | 'unavailable';
    error?: string;
    availableModels?: string[];
}
