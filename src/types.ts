/**
 * 1C:Enterprise BSL AI Copilot Types & Data Contracts
 */

export interface MetadataField {
    name: string;
    synonym?: string;
    type?: string;
    role?: 'attribute' | 'dimension' | 'resource';
}

export interface MetadataObject {
    kind: 'Справочник' | 'Документ' | 'РегистрНакопления' | 'РегистрСведений' | 'ПланВидовХарактеристик' | 'Перечисление';
    name: string;
    synonym?: string;
    registerType?: 'Остатки' | 'Обороты';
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
}
