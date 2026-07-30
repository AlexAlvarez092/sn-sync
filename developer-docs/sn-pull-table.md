# Command: sn: pull table

- Command ID: sn-sync.pull-table
- Entry point: src/commands/snPullTableCommand.ts
- Registration: src/extension.ts

## Purpose

Pull records for one configured table only, without running a full pull.

## Primary use cases

- Refresh one table (for example `sp_widget`) after remote updates.
- Avoid full sync when working in a focused area.
- Rebuild local files and index metadata for a single table.

## Preconditions

1. Workspace is open.
2. Sync configuration contains at least one setting.
3. User selects one table from configured settings.
4. Valid connection auth is available.

## Relevant configuration

- sn-sync.rootDir
- sn-sync.pull.clearBeforePull (ask | delete | keep)
- sn-sync.pull.skipEmptyFields (boolean, default `false`) — when `true`, `SnPullService` skips writing a local file (and the corresponding index entry) for any field whose ServiceNow content resolves to an empty string.

## Step-by-step logic

1. Resolve `workspaceFolderUri`.
2. If missing, show `SN_SYNC_MESSAGES.NO_WORKSPACE`.
3. Load settings with `configService.getSyncSettings`.
4. If empty, show `SN_SYNC_MESSAGES.PULL_NO_SETTINGS`.
5. Build table picker from unique table names in settings.
6. Show Quick Pick with `SN_SYNC_MESSAGES.PULL_TABLE_PROMPT`.
7. If canceled, show `SN_SYNC_MESSAGES.PULL_TABLE_CANCELLED`.
8. Resolve effective preferences via `resolvePreferences`.
9. Ensure `rootDir` exists with `ensureDirectoryExists`.
10. Evaluate `pull.clearBeforePull` preference:

- `delete`: clear each setting folder for the selected table before pull (e.g. `rootDir/widgets/`). Other tables' folders are untouched.
- `keep`: skip cleanup.
- `ask`: prompt user (`Clear src` / `Keep src`) before proceeding.

11. Start progress notification with `SN_SYNC_MESSAGES.PULL_PROGRESS_TITLE`.
12. Collect pull metadata via shared `onFileWritten` callback (`createPullFileWrittenHandler`).
13. Execute table-scoped pull:

- Preferred path: `pullService.pullTable(...)`.
- Fallback path: `pullService.pullConfiguredScripts(...)` using settings filtered by selected table.

14. Persist index state with `indexService.replaceTableSnapshot(workspaceFolderUri, selectedTable, ...)`.
    Only entries for the selected table are replaced; entries for other tables are preserved.
15. Report progress completion.
16. Show success with `SN_SYNC_MESSAGES.PULL_TABLE_SUCCESS_PREFIX` + files/records/table.
17. On error, show `SN_SYNC_MESSAGES.PULL_TABLE_FAILED_PREFIX` + normalized details.

## Batching behavior

`SnPullService.pullTable` batches records by table and query group:

- Filters settings by selected table.
- Groups matched settings by `setting.query`.
- For each query group:
  - Builds a union of required fields across settings (`key`, `sys_id`, synced fields, subdir tokens).
  - Executes one request stream per query group (including pagination when needed).
  - Reuses each fetched record to write all matching local files for that group.

This avoids one request per synced field and keeps multi-field records efficient.

## Index behavior

This command replaces index entries scoped to the selected table only (`replaceTableSnapshot`).

Entries for other tables are preserved. Only entries belonging to the selected table are removed and rewritten with the files written during this run.

## Rename cleanup

When the selected table's destination folder is **not** cleared before pull (`clearBeforePull` = `keep`, or the user skips the `ask` prompt), a previously indexed record (same `table`/`sys_id`/`fieldName`) that now resolves to a different local path (its key/name field was renamed remotely) is reconciled automatically by `SnSyncIndexService`:

- If the old local file is unmodified (`hash(oldFileContent) === entry.baseHash`), it is deleted and its stale index entry is removed. The user is informed via `SN_SYNC_MESSAGES.PULL_RENAME_CLEANUP_PREFIX`.
- If the old local file has unpushed local modifications, it is left untouched (no data loss) and the user is warned via `SN_SYNC_MESSAGES.PULL_RENAME_CONFLICT_PREFIX` so the conflict can be resolved manually.
- If the old local file is already missing on disk, the stale entry is silently dropped.

When `clearBeforePull` = `delete`, the setting folder is cleared first, so any orphaned file is already removed and this reconciliation has nothing to do.

## Side effects

- Creates `rootDir` if it does not exist.
- Optionally clears the selected table's setting folders before pull (not `rootDir`) based on `pull.clearBeforePull`.
- Writes local files for selected table records.
- Replaces sync index entries for the selected table only (other tables' entries are preserved).
- May delete an orphaned local file left behind by a remote rename when the folder isn't cleared first (see Rename cleanup above).
- When `sn-sync.pull.skipEmptyFields` is enabled, fields with empty ServiceNow content are not written to disk and are not added to the index snapshot.

## Direct dependencies

- `SnSyncConfigService`
- `SnPullService`
- `SnSyncIndexService`
- `snPreferencesService` (`resolvePreferences`)
- `snFolderService` (`ensureDirectoryExists`)
- `snPullProgressService` (`createPullFileWrittenHandler`)
- `snCommandRuntime` helpers (`getWorkspaceFolderOrShowError`, `withNotificationProgress`, `showPrefixedCommandError`)

## Sequence diagram

```mermaid
sequenceDiagram
   participant U as User
   participant C as sn: pull table command
   participant CFG as SnSyncConfigService
   participant PREF as Preferences Service
   participant R as Runtime
   participant P as SnPullService
   participant I as SnSyncIndexService

   U->>C: Run command
   C->>R: getWorkspaceFolderUri()
   alt No workspace
      C->>R: showErrorMessage(NO_WORKSPACE)
   else Workspace exists
      C->>CFG: getSyncSettings()
      alt No settings
         C->>R: showInformationMessage(PULL_NO_SETTINGS)
      else Settings exist
         C->>R: showQuickPick(tables)
         alt Picker canceled
            C->>R: showInformationMessage(PULL_TABLE_CANCELLED)
         else Table selected
            C->>PREF: resolvePreferences()
            C->>R: evaluate clearBeforePull
            C->>R: withProgress(PULL_PROGRESS_TITLE)
            C->>P: pullTable(selectedTable)
            P-->>C: onFileWritten callbacks + summary
            C->>I: replaceTableSnapshot(selectedTable, indexUpdates)
            C->>R: showInformationMessage(PULL_TABLE_SUCCESS_PREFIX + totals)
         end
      end
   end
```

## Troubleshooting

- Symptom: "No sync settings found"
  - Cause: `.snsyncrc` has no valid settings array.
  - Resolution: Run `sn: init` and validate `settings` in `.snsyncrc`.

- Symptom: Table picker does not show expected table
  - Cause: Table is not present in configured settings.
  - Resolution: Add/update table settings and rerun.

- Symptom: Pull table succeeds but expected files are missing
  - Cause: Record key field was empty or query returned no matching records.
  - Resolution: Verify `key`, `query`, and table data in ServiceNow.

- Symptom: Pull table fails with invalid path segment
  - Cause: A setting contains malformed workspace path fragments or table name.
  - Resolution: Correct setting values in `.snsyncrc` and rerun.
