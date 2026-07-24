import * as path from "node:path";
import * as vscode from "vscode";
import { SN_SYNC_STORAGE_KEYS } from "@shared/constants/snSyncConstants.js";
import {
  type SnPullIndexUpdate,
  type SnSyncIndexEntry,
  type SnSyncIndexReconciliationResult,
  type SnSyncIndexState,
} from "@shared/models/syncIndex.js";
import { hashText } from "@shared/services/hashService.js";

export interface SnSyncIndexCandidate {
  entry: SnSyncIndexEntry;
  localContent: string;
  localHash: string;
}

export interface SnSyncIndexServiceApi {
  recordPullFiles(
    workspaceFolderUri: vscode.Uri,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult>;
  clearIndex?(workspaceFolderUri: vscode.Uri): Promise<void>;
  replacePullSnapshot?(
    workspaceFolderUri: vscode.Uri,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult>;
  replaceTableSnapshot?(
    workspaceFolderUri: vscode.Uri,
    table: string,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult>;
  findEntryByLocalPath(
    workspaceFolderUri: vscode.Uri,
    localPath: string,
  ): Promise<SnSyncIndexEntry | undefined>;
  toWorkspaceRelativePath(
    workspaceFolderUri: vscode.Uri,
    fileUri: vscode.Uri,
  ): string;
  getModifiedCandidates(
    workspaceFolderUri: vscode.Uri,
  ): Promise<SnSyncIndexCandidate[]>;
  updateBaseHashes(
    workspaceFolderUri: vscode.Uri,
    updates: Array<{
      localPath: string;
      table: string;
      sysId: string;
      fieldName: string;
      baseHash: string;
    }>,
  ): Promise<void>;
}

export class SnSyncIndexService implements SnSyncIndexServiceApi {
  public constructor(
    private readonly state: vscode.Memento,
    private readonly fsApi: typeof vscode.workspace.fs = vscode.workspace.fs,
    private readonly caseInsensitivePaths = ["darwin", "win32"].includes(
      process.platform,
    ),
  ) {}

  public async recordPullFiles(
    workspaceFolderUri: vscode.Uri,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult> {
    if (updates.length === 0) {
      return this.createEmptyReconciliationResult();
    }

    const state = this.getState(workspaceFolderUri);
    const result = await this.applyPullUpdates(
      workspaceFolderUri,
      state,
      updates,
      { ...state.entries },
    );

    await this.saveState(workspaceFolderUri, state);

    return result;
  }

  public async replacePullSnapshot(
    workspaceFolderUri: vscode.Uri,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult> {
    const previousState = this.getState(workspaceFolderUri);
    const state: SnSyncIndexState = {
      version: 1,
      entries: {},
    };

    const result = await this.applyPullUpdates(
      workspaceFolderUri,
      state,
      updates,
      previousState.entries,
    );

    await this.saveState(workspaceFolderUri, state);

    return result;
  }

  public async replaceTableSnapshot(
    workspaceFolderUri: vscode.Uri,
    table: string,
    updates: SnPullIndexUpdate[],
  ): Promise<SnSyncIndexReconciliationResult> {
    const state = this.getState(workspaceFolderUri);
    const previousTableEntries: Record<string, SnSyncIndexEntry> = {};

    for (const key of Object.keys(state.entries)) {
      if (state.entries[key].table === table) {
        previousTableEntries[key] = state.entries[key];
        delete state.entries[key];
      }
    }

    const result = await this.applyPullUpdates(
      workspaceFolderUri,
      state,
      updates,
      previousTableEntries,
    );

    await this.saveState(workspaceFolderUri, state);

    return result;
  }

  public async clearIndex(workspaceFolderUri: vscode.Uri): Promise<void> {
    await this.saveState(workspaceFolderUri, {
      version: 1,
      entries: {},
    });
  }

  private async applyPullUpdates(
    workspaceFolderUri: vscode.Uri,
    state: SnSyncIndexState,
    updates: SnPullIndexUpdate[],
    lookupEntries: Record<string, SnSyncIndexEntry>,
  ): Promise<SnSyncIndexReconciliationResult> {
    const result = this.createEmptyReconciliationResult();

    if (updates.length === 0) {
      return result;
    }

    const now = new Date().toISOString();

    for (const update of updates) {
      const normalizedLocalPath = this.normalizeLocalPath(update.localPath);

      const renamedFrom = this.findRenamedSourceEntry(
        lookupEntries,
        update,
        normalizedLocalPath,
      );

      if (renamedFrom) {
        await this.reconcileRenamedEntry(
          workspaceFolderUri,
          state,
          renamedFrom,
          result,
        );
        delete lookupEntries[renamedFrom.key];
      }

      // Keep only one index entry per physical file path.
      this.removeEntriesByLocalPath(state, normalizedLocalPath);

      const key = this.buildEntryKey(update);
      state.entries[key] = {
        localPath: normalizedLocalPath,
        table: update.table,
        sysId: update.sysId,
        fieldName: update.fieldName,
        baseHash: update.baseHash,
        updatedAt: now,
      };
    }

    return result;
  }

  /**
   * Finds a previously indexed entry that represents the same remote record
   * (table + sys_id + field) as `update` but under a different local path.
   * This signals that the record was renamed remotely and the old local file
   * is now orphaned.
   */
  private findRenamedSourceEntry(
    lookupEntries: Record<string, SnSyncIndexEntry>,
    update: SnPullIndexUpdate,
    normalizedLocalPath: string,
  ): { key: string; entry: SnSyncIndexEntry } | undefined {
    const comparableNewPath = this.normalizeComparableLocalPath(
      normalizedLocalPath,
    );

    for (const [key, entry] of Object.entries(lookupEntries)) {
      if (
        entry.table === update.table &&
        entry.sysId === update.sysId &&
        entry.fieldName === update.fieldName &&
        this.normalizeComparableLocalPath(entry.localPath) !== comparableNewPath
      ) {
        return { key, entry };
      }
    }

    return undefined;
  }

  /**
   * Cleans up the orphaned local file/entry left behind by a rename, unless
   * the old file has unpushed local modifications, in which case both the
   * file and its stale entry are preserved to avoid data loss.
   */
  private async reconcileRenamedEntry(
    workspaceFolderUri: vscode.Uri,
    state: SnSyncIndexState,
    renamed: { key: string; entry: SnSyncIndexEntry },
    result: SnSyncIndexReconciliationResult,
  ): Promise<void> {
    const oldLocalUri = vscode.Uri.joinPath(
      workspaceFolderUri,
      renamed.entry.localPath,
    );

    let localHash: string;
    try {
      const fileContent = await this.fsApi.readFile(oldLocalUri);
      localHash = hashText(new TextDecoder().decode(fileContent));
    } catch {
      // Old file is already gone; just drop the stale entry.
      delete state.entries[renamed.key];
      return;
    }

    if (localHash !== renamed.entry.baseHash) {
      result.conflictedLocalPaths.push(renamed.entry.localPath);
      return;
    }

    try {
      await this.fsApi.delete(oldLocalUri, {
        recursive: false,
        useTrash: false,
      });
    } catch {
      // Best-effort cleanup; still drop the stale index entry below.
    }

    delete state.entries[renamed.key];
    result.cleanedLocalPaths.push(renamed.entry.localPath);
  }

  private createEmptyReconciliationResult(): SnSyncIndexReconciliationResult {
    return {
      cleanedLocalPaths: [],
      conflictedLocalPaths: [],
    };
  }

  public async findEntryByLocalPath(
    workspaceFolderUri: vscode.Uri,
    localPath: string,
  ): Promise<SnSyncIndexEntry | undefined> {
    const normalizedPath = this.normalizeComparableLocalPath(localPath);
    const state = this.getState(workspaceFolderUri);

    return Object.values(state.entries).find(
      (entry) =>
        this.normalizeComparableLocalPath(entry.localPath) === normalizedPath,
    );
  }

  public async getModifiedCandidates(
    workspaceFolderUri: vscode.Uri,
  ): Promise<SnSyncIndexCandidate[]> {
    const state = this.getState(workspaceFolderUri);
    const candidates: SnSyncIndexCandidate[] = [];

    for (const entry of Object.values(state.entries)) {
      const localUri = vscode.Uri.joinPath(workspaceFolderUri, entry.localPath);

      let fileContent: Uint8Array;
      try {
        fileContent = await this.fsApi.readFile(localUri);
      } catch {
        continue;
      }

      const localContent = new TextDecoder().decode(fileContent);
      const localHash = hashText(localContent);

      if (localHash === entry.baseHash) {
        continue;
      }

      candidates.push({
        entry,
        localContent,
        localHash,
      });
    }

    return candidates;
  }

  public async updateBaseHashes(
    workspaceFolderUri: vscode.Uri,
    updates: Array<{
      localPath: string;
      table: string;
      sysId: string;
      fieldName: string;
      baseHash: string;
    }>,
  ): Promise<void> {
    if (updates.length === 0) {
      return;
    }

    const state = this.getState(workspaceFolderUri);
    const now = new Date().toISOString();

    for (const update of updates) {
      const key = this.buildEntryKey(update);
      const existing = state.entries[key];
      if (!existing) {
        continue;
      }

      state.entries[key] = {
        ...existing,
        baseHash: update.baseHash,
        updatedAt: now,
      };
    }

    await this.saveState(workspaceFolderUri, state);
  }

  public toWorkspaceRelativePath(
    workspaceFolderUri: vscode.Uri,
    fileUri: vscode.Uri,
  ): string {
    return this.normalizeLocalPath(
      path.relative(workspaceFolderUri.fsPath, fileUri.fsPath),
    );
  }

  private getStorageKey(workspaceFolderUri: vscode.Uri): string {
    return `${SN_SYNC_STORAGE_KEYS.SYNC_INDEX_PREFIX}:${workspaceFolderUri.toString()}`;
  }

  private getState(workspaceFolderUri: vscode.Uri): SnSyncIndexState {
    const raw = this.state.get<SnSyncIndexState>(
      this.getStorageKey(workspaceFolderUri),
    );

    if (!raw || raw.version !== 1 || typeof raw.entries !== "object") {
      return {
        version: 1,
        entries: {},
      };
    }

    return raw;
  }

  private async saveState(
    workspaceFolderUri: vscode.Uri,
    state: SnSyncIndexState,
  ): Promise<void> {
    await this.state.update(this.getStorageKey(workspaceFolderUri), state);
  }

  private buildEntryKey(update: {
    localPath: string;
    table: string;
    sysId: string;
    fieldName: string;
  }): string {
    return [
      this.normalizeComparableLocalPath(update.localPath),
      update.table,
      update.sysId,
      update.fieldName,
    ].join("::");
  }

  private normalizeLocalPath(localPath: string): string {
    return localPath.replace(/\\/g, "/").trim();
  }

  private normalizeComparableLocalPath(localPath: string): string {
    const normalized = this.normalizeLocalPath(localPath);
    return this.caseInsensitivePaths ? normalized.toLowerCase() : normalized;
  }

  private removeEntriesByLocalPath(
    state: SnSyncIndexState,
    localPath: string,
  ): void {
    const comparableLocalPath = this.normalizeComparableLocalPath(localPath);

    for (const key of Object.keys(state.entries)) {
      if (
        this.normalizeComparableLocalPath(state.entries[key].localPath) ===
        comparableLocalPath
      ) {
        delete state.entries[key];
      }
    }
  }
}
