import * as vscode from "vscode";
import type { SnSyncIndexReconciliationResult } from "@shared/models/syncIndex.js";
import { SN_SYNC_MESSAGES } from "@shared/constants/snSyncConstants.js";
import type { SnBaseCommandRuntime } from "@shared/services/snCommandRuntime.js";

export interface SnPullIndexUpdateItem {
  localPath: string;
  table: string;
  sysId: string;
  fieldName: string;
  baseHash: string;
}

export interface SnPullFileWrittenEvent {
  settingFolder: string;
  fileName: string;
  localPath?: string;
  table?: string;
  sysId?: string;
  fieldName?: string;
  baseHash?: string;
}

export function createPullFileWrittenHandler(
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  indexUpdates: SnPullIndexUpdateItem[],
): (event: SnPullFileWrittenEvent) => void {
  let visibleFilesWritten = 0;

  return ({
    settingFolder,
    fileName,
    localPath,
    table,
    sysId,
    fieldName,
    baseHash,
  }: SnPullFileWrittenEvent) => {
    visibleFilesWritten += 1;
    progress.report({
      message: `Writing ${visibleFilesWritten} files... (${settingFolder}/${fileName})`,
    });

    if (!sysId || !localPath || !table || !fieldName || !baseHash) {
      return;
    }

    indexUpdates.push({
      localPath,
      table,
      sysId,
      fieldName,
      baseHash,
    });
  };
}

/**
 * Surfaces the outcome of stale-file reconciliation (triggered when a
 * remote record rename leaves a previous local file/index entry orphaned)
 * to the user through the command runtime.
 */
export function reportPullRenameReconciliation(
  runtime: Pick<SnBaseCommandRuntime, "showInformationMessage">,
  result: SnSyncIndexReconciliationResult,
): void {
  if (result.cleanedLocalPaths.length > 0) {
    void runtime.showInformationMessage(
      `${SN_SYNC_MESSAGES.PULL_RENAME_CLEANUP_PREFIX} ${result.cleanedLocalPaths.join(", ")}`,
    );
  }

  if (result.conflictedLocalPaths.length > 0) {
    void runtime.showInformationMessage(
      `${SN_SYNC_MESSAGES.PULL_RENAME_CONFLICT_PREFIX} ${result.conflictedLocalPaths.join(", ")}`,
    );
  }
}
