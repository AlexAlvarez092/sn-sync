# Command: sn: push current

- Command ID: sn-sync.push-current
- Entry point: src/commands/snPushCurrentCommand.ts
- Registration: src/extension.ts

## Purpose

Push exactly the active editor file to ServiceNow with remote baseline verification and interactive conflict resolution.

## Default shortcut

`ctrl+shift+c ctrl+shift+up` (same combination on all platforms, including macOS).

## Execution feedback

When the command starts, sn-sync shows an immediate status-bar spinner with command-specific text.
The spinner is debounced to avoid flicker on very fast executions.

## Write safety model

The command enforces these guards before remote upload:

1. File is indexed.
2. File has local changes.
3. Remote baseline is verified against indexed baseHash.

Unsaved editor changes are persisted to disk automatically before guard evaluation. If the save fails, the command aborts.

If guard 3 detects a mismatch, the command opens interactive conflict resolution.

## Preconditions

1. Workspace is open.
2. An active text editor exists.
3. Active file is indexed from prior pull activity.
4. ServiceNow connection auth is valid.

## Step-by-step logic

1. Resolve workspaceFolderUri.
2. If missing, show SN_SYNC_MESSAGES.NO_WORKSPACE.
3. Resolve active editor.
4. If missing, show SN_SYNC_MESSAGES.PUSH_CURRENT_NO_EDITOR.
5. Resolve workspace-relative localPath using indexService.toWorkspaceRelativePath.
6. Resolve indexed entry using findEntryByLocalPath.
7. If entry is missing, show SN_SYNC_MESSAGES.PUSH_CURRENT_NOT_INDEXED.
8. If document.isDirty, call document.save().
   - If save returns false, show SN_SYNC_MESSAGES.PUSH_CURRENT_SAVE_FAILED and abort.
9. Read active editor text and compute localHash.
10. If localHash equals entry.baseHash, show SN_SYNC_MESSAGES.PUSH_CURRENT_NO_LOCAL_CHANGES.
11. Fetch remote field content and compute remoteHash.
12. If remoteHash differs from entry.baseHash, resolve conflict interactively:
    - Overwrite remote: push current local content.
    - Discard local: write remote content to local file and update baseline hash without push.
    - Skip (dismissed picker or dismissed confirmation): keep both sides unchanged and exit without push.
13. If no conflict, push local content via pushFieldContent.
14. Update baseline hash from returned stored content and persist with indexService.updateBaseHashes.
15. Show success with uploaded count and conflict summary.
16. On any thrown error, show SN_SYNC_MESSAGES.PUSH_CURRENT_FAILED_PREFIX + details.

## Side effects

- Remote write to one ServiceNow record field.
- Baseline hash update for one index entry when push succeeds.
- For discard-local decision, local file content is replaced with remote and baseline is updated without remote write.
- If the document had unsaved changes, the file is saved to disk before the push proceeds.

## Request safety model

- The underlying push service validates and encodes dynamic ServiceNow path segments before issuing GET/PATCH requests.
- Malformed indexed values such as table names or `sys_id` fail fast before any network call is attempted.

## Conflict handling

Conflict detection compares:

- Known local baseline (entry.baseHash)
- Current remote state (remoteHash)

When mismatched, command offers:

- Overwrite remote
- Discard local

Final message includes a conflict summary with counters.

## Direct dependencies

- SnPushService
- SnSyncIndexService
- hashText
- snPushConflictResolutionService
- SN_SYNC_MESSAGES
- snCommandRuntime helpers (runWithCommandStatus, getWorkspaceFolderOrShowError, showPrefixedCommandError)

## Sequence diagram

```mermaid
sequenceDiagram
	participant U as User
	participant C as sn: push current command
	participant R as Runtime
	participant I as SnSyncIndexService
	participant P as SnPushService
	participant N as ServiceNow API

	U->>C: Run command
	C->>R: getWorkspaceFolderUri()
	alt No workspace
		C->>R: showErrorMessage(NO_WORKSPACE)
	else Workspace exists
		C->>R: getActiveTextEditor()
		alt No active editor
			C->>R: showInformationMessage(PUSH_CURRENT_NO_EDITOR)
		else Editor exists
			C->>I: findEntryByLocalPath(localPath)
			alt Not indexed
				C->>R: showInformationMessage(PUSH_CURRENT_NOT_INDEXED)
			else Indexed
				alt document.isDirty
					C->>C: document.save()
					alt Save failed
						C->>R: showErrorMessage(PUSH_CURRENT_SAVE_FAILED)
					end
				end
				C->>C: hash local content
				alt No local changes
					C->>R: showInformationMessage(PUSH_CURRENT_NO_LOCAL_CHANGES)
				else Local changes exist
					C->>P: getRemoteFieldContent(entry)
					P->>N: GET record field
					N-->>P: remote content
					C->>C: hash remote content
					alt Conflict detected
						C->>C: resolveConflictInteractive()
						alt Overwrite remote
							C->>P: pushFieldContent(entry, localContent)
						else Discard local
							C->>I: updateBaseHashes(hash(remoteContent))
							C->>R: showInformationMessage(PUSH_CURRENT_SUCCESS + summary)
						else Skip
							C->>R: showInformationMessage(PUSH_CURRENT_SUCCESS + summary)
						end
					else No conflict
						C->>P: pushFieldContent(entry, localContent)
						P->>N: PATCH record field
						N-->>P: stored field value
						C->>I: updateBaseHashes(hash(storedValue))
						C->>R: showInformationMessage(PUSH_CURRENT_SUCCESS + summary)
					end
				end
			end
		end
	end
```

## Troubleshooting

- Symptom: "Failed to save the current file before pushing"
  - Cause: VS Code could not persist the unsaved document to disk (e.g., file system error, read-only file).
  - Resolution: Resolve the save error manually (check disk space, file permissions), then retry the push.

- Symptom: "Active file is not indexed"
  - Cause: File has no index entry.
- Resolution: Run sn: pull (all files) or sn: pull by sys_id first.

- Symptom: Conflict error appears
  - Cause: Remote baseline changed since last local baseline.
  - Resolution: Use one of the interactive options (overwrite remote, discard local).

- Symptom: Command finishes with 0 files uploaded and conflict counters
  - Cause: You selected Skip or Discard local.
  - Resolution: Expected behavior. Re-run after editing if you still want to push.

- Symptom: Push succeeds but file still appears modified
  - Cause: Local content changed again after the push or index state is stale.
- Resolution: Save file, rerun push if needed, or run `sn: reset` -> `reset index` and then `sn: pull` -> `all files` to rebuild baseline.

- Symptom: Push fails with an invalid path segment error
  - Cause: The indexed entry contains a malformed table name or `sys_id`.
  - Resolution: Refresh the index from a valid pull, or inspect the stored sync/index data before retrying.
