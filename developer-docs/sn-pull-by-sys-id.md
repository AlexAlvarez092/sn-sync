# Command: sn: pull by sys_id

- Command ID: sn-sync.pull-by-sys-id
- Entry point: src/commands/snPullBySysIdCommand.ts
- Registration: src/extension.ts

## Purpose

Execute a targeted pull for a single ServiceNow record (by sys_id), using a table selected by the user from existing sync settings.

## Default shortcut

- macOS: `cmd+alt+shift+p`
- Windows/Linux: `ctrl+alt+shift+p`

## When to use it

- Quickly retrieve one specific record without running full pull.
- Reconcile one missing/outdated local file.

## Preconditions

1. Workspace is open.
2. Sync configuration contains at least one setting.
3. Valid connection auth is available.

## Relevant configuration

- sn-sync.rootDir
- sn-sync.pull.skipEmptyFields (boolean, default `false`) — when `true`, `SnPullService` skips writing a local file (and the corresponding index entry) for any field whose ServiceNow content resolves to an empty string.

## Step-by-step logic

1. Resolve workspaceFolderUri.
2. If missing, show SN_SYNC_MESSAGES.NO_WORKSPACE.
3. Load settings with getSyncSettings.
4. If empty, show SN_SYNC_MESSAGES.PULL_NO_SETTINGS.
5. Build QuickPick items from settings:
   - label: folder
   - description: table
   - detail: original query
6. Show table picker (showQuickPick).
7. If canceled, show SN_SYNC_MESSAGES.PULL_BY_SYS_ID_CANCELLED.
8. Prompt for sys_id with showInputBox and inline non-empty validation.
   - Input must match 32 hex characters.
9. If canceled, show SN_SYNC_MESSAGES.PULL_BY_SYS_ID_CANCELLED.
10. Trim final input.
11. If empty after trim, show SN_SYNC_MESSAGES.PULL_BY_SYS_ID_INVALID_SYS_ID.
12. Resolve preferences (rootDir) through resolvePreferences.
13. Ensure rootDir exists.
14. Execute targeted pull with one of two paths:

- Preferred path: pullService.pullRecordBySysId(context, workspaceFolderUri, settings, selected.table, sysId, ...).
- Fallback path: clone selected setting with query forced to sys_id=<value> and call pullService.pullConfiguredScripts(...).

15. Use onFileWritten callback for progress and index metadata accumulation.
16. onFileWritten (created by createPullFileWrittenHandler):
    - reports Writing N files progress
    - accumulates complete metadata entries into indexUpdates
17. Persist indexUpdates with indexService.recordPullFiles.
18. Report final progress increment to 100.
19. Show success with summary metrics.
20. On any error, show SN_SYNC_MESSAGES.PULL_BY_SYS_ID_FAILED_PREFIX + details.

## Differences vs sn: pull all files

- Processes one selected table and can write files for all matching settings in that table.
- Does not pre-clear rootDir.
- Performs partial index update (recordPullFiles), not full snapshot replacement.
- Uses table-scoped batched pull logic when available (`pullRecordBySysId`).

## Rename cleanup

If the previously indexed record (same `table`/`sys_id`/`fieldName`) now resolves to a different local path (its key/name field was renamed remotely), `SnSyncIndexService` reconciles the old, now-orphaned file automatically:

- If the old local file is unmodified (`hash(oldFileContent) === entry.baseHash`), it is deleted and its stale index entry is removed. The user is informed via `SN_SYNC_MESSAGES.PULL_RENAME_CLEANUP_PREFIX`.
- If the old local file has unpushed local modifications, it is left untouched (no data loss) and the user is warned via `SN_SYNC_MESSAGES.PULL_RENAME_CONFLICT_PREFIX` so the conflict can be resolved manually.
- If the old local file is already missing on disk, the stale entry is silently dropped.

## Side effects

- Writes one or more local files related to the selected record.
- Updates index entries for those written files.
- May delete an orphaned local file left behind by a remote rename (see Rename cleanup above).
- When `sn-sync.pull.skipEmptyFields` is enabled, fields with empty ServiceNow content are not written to disk and are not added to the index.

## Error and cancellation model

- UI cancellations are treated as expected exits (informational message).
- Invalid table path segments from sync settings fail before network calls.
- Infrastructure/API/filesystem problems are surfaced as command failures.

## Direct dependencies

- SnSyncConfigService
- SnPullService
- SnSyncIndexService
- snFolderService (ensureDirectoryExists)
- snPreferencesService (resolvePreferences)
- snPullProgressService (createPullFileWrittenHandler)
- snCommandRuntime helpers (withNotificationProgress, getWorkspaceFolderOrShowError, showPrefixedCommandError)

## Sequence diagram

```mermaid
sequenceDiagram
   participant U as User
   participant C as sn: pull by sys_id command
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
         C->>R: showQuickPick(settings)
         alt Picker canceled
            C->>R: showInformationMessage(PULL_BY_SYS_ID_CANCELLED)
         else Table selected
            C->>R: showInputBox(sys_id)
            alt Input canceled or blank
               C->>R: showInformationMessage/ showErrorMessage(cancel/invalid)
            else Valid sys_id
               C->>PREF: resolvePreferences()
               C->>P: pullConfiguredScripts(filteredSetting)
               P-->>C: onFileWritten callbacks + summary
               C->>I: recordPullFiles(indexUpdates)
               C->>R: showInformationMessage(PULL_BY_SYS_ID_SUCCESS_PREFIX + totals)
            end
         end
      end
   end
```

## Troubleshooting

- Symptom: Table picker is empty
  - Cause: No valid sync settings are configured.
  - Resolution: Validate settings in .snsyncrc and rerun.

- Symptom: "A valid sys_id is required"
  - Cause: Input was blank or whitespace.
  - Resolution: Paste a real ServiceNow sys_id.

- Symptom: Pull succeeds but no indexed entries are added
  - Cause: onFileWritten metadata is incomplete.
  - Resolution: Verify pull service emits localPath/table/sysId/fieldName/baseHash.

- Symptom: Pull by sys_id fails with an invalid path segment error
  - Cause: The selected sync setting contains a malformed table name for the ServiceNow Table API path.
  - Resolution: Fix the selected setting in `.snsyncrc` and retry.
