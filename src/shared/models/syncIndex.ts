export interface SnSyncIndexEntry {
  localPath: string;
  table: string;
  sysId: string;
  fieldName: string;
  baseHash: string;
  updatedAt: string;
}

export interface SnSyncIndexState {
  version: 1;
  entries: Record<string, SnSyncIndexEntry>;
}

export interface SnPullIndexUpdate {
  localPath: string;
  table: string;
  sysId: string;
  fieldName: string;
  baseHash: string;
}

/**
 * Result of reconciling stale local files/entries left behind when a record's
 * key field (e.g. name) changed remotely and it now resolves to a different
 * local path than the one previously recorded in the index.
 */
export interface SnSyncIndexReconciliationResult {
  /** Local paths whose orphaned (unmodified) file was deleted and stale entry removed. */
  cleanedLocalPaths: string[];
  /** Local paths that were skipped because they had unpushed local modifications. */
  conflictedLocalPaths: string[];
}
