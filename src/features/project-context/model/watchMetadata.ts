import * as vscode from 'vscode';
import { MetadataScanner } from '../../../metadataScanner';
import { clearInlineCompletionContextCache } from '../../../inlineCompletionContext';
import { invalidateProjectContext } from '../../../entities/project-context/model/contextEpoch';

const COOLDOWN_MS = 150;

/**
 * Watches configuration schema files and CommonModules BSL while ignoring
 * Forms/Templates/Help/ConfigDumpInfo noise and coalescing rapid save bursts
 * via leading-edge invalidation + trailing cooldown flush.
 */
export function watchMetadataChanges(): vscode.Disposable[] {
    if (typeof vscode.workspace.createFileSystemWatcher !== 'function') return [];
    const subscriptions: vscode.Disposable[] = [];
    const burstTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; trailing: boolean }>();

    const performInvalidate = (root: string) => {
        MetadataScanner.clearCache(root || undefined);
        invalidateProjectContext(root || undefined);
        clearInlineCompletionContextCache(root || undefined);
    };

    const handleEvent = (uri: vscode.Uri) => {
        const fsPath = uri?.fsPath || (typeof uri?.toString === 'function' ? uri.toString() : '');
        if (!fsPath || MetadataScanner.classifyWatchedPath(fsPath) === 'ignore') {
            return;
        }
        const root = vscode.workspace.getWorkspaceFolder?.(uri)?.uri.fsPath || '';
        const existing = burstTimers.get(root);
        if (existing) {
            existing.trailing = true;
            return;
        }
        performInvalidate(root);
        const state = {
            trailing: false,
            timer: setTimeout(() => {
                burstTimers.delete(root);
                if (state.trailing) {
                    performInvalidate(root);
                }
            }, COOLDOWN_MS)
        };
        burstTimers.set(root, state);
    };

    for (const pattern of ['**/*.{xml,mdo}', '**/metadata.json', '**/CommonModules/**/*.bsl', '**/ОбщиеМодули/**/*.bsl']) {
        const watcher = vscode.workspace.createFileSystemWatcher(pattern);
        subscriptions.push(
            watcher,
            watcher.onDidChange(handleEvent),
            watcher.onDidCreate(handleEvent),
            watcher.onDidDelete(handleEvent)
        );
    }
    subscriptions.push({
        dispose: () => {
            for (const state of burstTimers.values()) clearTimeout(state.timer);
            burstTimers.clear();
        }
    });
    return subscriptions;
}
