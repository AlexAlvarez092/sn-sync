# sn-sync Architecture

## Scope

This document explains how command handlers, services, runtime abstractions, configuration, and index state fit together in sn-sync.

## High-level design

sn-sync follows a command-service split:

- Commands orchestrate user interaction, workflow branching, progress, and final user messages.
- Services encapsulate business and infrastructure logic (ServiceNow API, index persistence, config handling, hashing).
- Shared modules provide reusable primitives (constants, runtime abstraction, folder helpers, error normalization).

## Main modules

- Commands: src/commands
- Services: src/services
- Shared constants/models/services: src/shared
- Extension activation: src/extension.ts

## Activation and command registration

On activation, the extension registers all command handlers from src/extension.ts.
It also registers a status bar service that exposes quick command entry points.
On deactivation, the extension performs no additional cleanup tasks.

Activation now uses a centralized service composition root (`createExtensionServices`) to build and share core services (auth, pull, push, report, index, config, background script) before wiring command registrations.

Registered commands:

- sn-sync.sn-init
- sn-sync.auth
- sn-sync.auth-config
- sn-sync.auth-validate
- sn-sync.reset
- sn-sync.reset-auth
- sn-sync.run-background-script
- sn-sync.open-current-in-instance
- sn-sync.pull
- sn-sync.pull-all-files
- sn-sync.pull-current
- sn-sync.pull-table
- sn-sync.pull-by-sys-id
- sn-sync.reset-index
- sn-sync.push
- sn-sync.push-current
- sn-sync.push-report
- sn-sync.push-modified

Status bar behavior:

- Reads `sn-sync.statusBar.*` settings.
- Supports `minimal` menu mode and `expanded` direct-button mode.
- Reuses existing command IDs for execution (no duplicate command logic).
- Updates visibility based on workspace/editor context and configuration changes.

## Core data flows

### 1) Pull flow

- Input: sync settings + auth + workspace preferences
- Process: fetch records -> write files -> collect index metadata
- Output: full index snapshot replacement

### Unified pull entry flow

- Input: workspace context + user scope selection
- Process: choose `all files`, `current file`, `table`, or `by sys_id` via quick pick -> dispatch to dedicated pull flows
- Output: delegates without duplicating pull implementation logic

The pull specialized commands (`pull current`, `pull table`, `pull by sys_id`) now share a common scoped helper for settings resolution, root directory preparation, progress wiring, and index update persistence.

### Pull current flow

- Input: active editor file + indexed record metadata
- Process: resolve current file index entry -> targeted pull by table + sys_id -> incremental index update
- Output: refreshed local files for the selected record and updated index metadata

### Pull table flow

- Input: selected table from configured settings
- Process: table selection -> table-scoped pull with batched multi-field requests per query group -> incremental index update
- Output: refreshed local files for one table and updated index metadata

### 2) Push active flow

- Input: active editor file + index entry
- Process: local change check -> remote conflict check -> interactive resolve (overwrite remote/discard local/skip) -> push when applicable
- Output: one remote write + one baseline update, or local discard + baseline update

### 3) Push modified flow

- Input: all modified index candidates
- Process: full conflict pre-check -> interactive per-file resolution -> group selected files by record identity -> one PATCH per record group
- Output: batch remote writes + batch baseline updates for uploaded files + optional local discard updates

### Unified push entry flow

- Input: workspace context + user scope selection
- Process: choose `all files`, `current file`, or `report` via quick pick -> dispatch to `sn-sync.push-modified`, `sn-sync.push-current`, or `sn-sync.push-report`
- Output: delegates to existing push workflows without duplicating push logic

Orchestrator commands (`sn: pull`, `sn: push`, `sn: auth`, `sn: reset`) now share a common scope-dispatch helper for quick-pick selection, cancellation handling, and prefixed error wrapping.

### 4) Run background script flow

- Input: script file content + authenticated instance context
- Process: resolve active editor script source (selection-first, then full file) -> validate language/content -> prompt scope (`global` or custom) -> send to ServiceNow background script endpoint -> render HTML response in a webview panel
- Output: execution result + dedicated result tab

### 5) Push report flow

- Input: modified candidates
- Process: scope/update-set resolution
- Output: markdown report only (read-only behavior)

### 6) Open current in instance flow

- Input: active editor file + index entry + resolved instance URL
- Process: local path -> index lookup -> record URL build -> open external browser
- Output: browser navigation to the exact ServiceNow record

## Sync index model

Index data is stored in workspaceState and represented by entries containing:

- localPath
- table
- sysId
- fieldName
- baseHash
- updatedAt

Operationally:

- pull uses replacePullSnapshot for full baseline refresh
- pull-by-sys-id uses recordPullFiles for incremental index updates
- push commands use updateBaseHashes to advance baseline from the values stored remotely after successful writes
- reset-index uses clearIndex to wipe all entries

## Runtime abstraction pattern

Each command defines a runtime interface that extends the shared base runtime.

Common benefits:

- Decouples command logic from direct VS Code APIs
- Improves unit testability
- Enables deterministic testing with mocked UI and progress

Current shared runtime helpers:

- getWorkspaceFolderOrShowError: standard workspace precondition and NO_WORKSPACE message.
- withNotificationProgress: consistent notification progress UI across commands.
- runWithCommandStatus: immediate status-bar command execution feedback with per-command message and debounce.
- registerCommandWithStatus: shared command registration helper that wraps `runWithCommandStatus` and pushes disposables to subscriptions; command modules use this to avoid repeated registration boilerplate. It also enforces a process-wide execution lock (see below).
- showPrefixedCommandError: standardized prefixed command error output.
- runScopeDispatcherCommand: common quick-pick scope dispatch for orchestrator commands.

## Global command execution lock

All sn-sync commands are registered via `registerCommandWithStatus`, which enforces a single process-wide lock shared by every command (push, pull, reset, auth, help, etc.), not just repeated invocations of the same command:

- A module-level in-flight flag is set before `task()` runs and cleared in a `finally` block, so it is released even if the task throws.
- If a command is invoked while the flag is already set, the invocation is rejected immediately: no queueing, no silent delay. The user sees `SN_SYNC_MESSAGES.COMMAND_ALREADY_RUNNING` via `vscode.window.showWarningMessage`, and the blocked invocation's `task()` never runs.
- This prevents concurrent reads/writes to `SnSyncIndexService` state and concurrent local file writes when two different sn-sync commands (e.g. push and pull) would otherwise race.
- The lock lives entirely inside `registerCommandWithStatus`; individual command files do not implement any locking logic themselves.
- **Reentrant/nested exception**: scope-dispatcher commands (`sn: pull`, `sn: push`) show a quick pick and then invoke a concrete scoped command via `vscode.commands.executeCommand` while still holding the lock (see `snScopeDispatcherService.ts`). Because that concrete command is *also* registered via `registerCommandWithStatus`, it would otherwise see the lock already held by its own outer dispatcher and be falsely blocked. To avoid this, `registerCommandWithStatus` tracks the current async call chain with `AsyncLocalStorage<true>` (`commandLockContext`): the outer command's invocation runs inside `commandLockContext.run(true, ...)`, so any nested command invoked synchronously or asynchronously from within that same chain (including through the real `vscode.commands.executeCommand` dispatch) sees `commandLockContext.getStore() === true` and is allowed to run without re-acquiring or releasing the lock. Genuinely unrelated invocations (a second, independent user action while the first command is still running) do not share that async context and are still blocked as before. See issue #107.

## Error strategy

Command-level strategy:

- Early exits for missing preconditions (workspace, editor, settings, index entries)
- High-level try/catch around command business flow
- User-facing message prefixes from SN_SYNC_MESSAGES plus stable error codes
- Error normalization via showPrefixedCommandError and snErrorService
- Structured diagnostics logging to output channel `sn-sync diagnostics`
- Sensitive context redaction before diagnostics are written (both by sensitive key names and by sensitive value patterns)

Error message shape:

- `<prefix> (<ERROR_CODE>) <details>`

See `docs/error-handling.md` for the current code catalog and troubleshooting flow.

Service-level strategy:

- Validate auth availability before network calls
- Validate and encode dynamic ServiceNow path segments before URL assembly
- Resolve explicit auth type from Secret Storage (`sn: auth`) without implicit fallback between methods
  - basic: build Authorization header from username/password
  - oauth: use bearer token and refresh when near expiry (when refresh token is available)
- Validate instance URL policy both at auth save time and at runtime auth resolution
  - HTTPS only
  - default host allowlist (`service-now.com`)
  - optional custom host allowlist via settings
- `validateAuth` uses resolved headers and validates against `sys_user` in ServiceNow.
- Normalize HTTP failures into actionable messages
- Keep business-specific edge handling inside services (for example report resolution notes)

Pull filesystem strategy:

- Pull destination URIs are composed with `vscode.Uri.joinPath` from workspace + configured fragments.
- `SnPullService` sanitizes generated path segments (record keys and subdir parts) for filesystem-safe filenames.
- Index metadata (`localPath`, `table`, `sysId`, `fieldName`, `baseHash`) is emitted through pull callbacks and persisted as command-level snapshots/updates.

Background script execution strategy:

- `SnBackgroundScriptService` executes scripts via the ServiceNow `/sys.scripts.do` endpoint.
- Scope resolution uses a multi-step fallback approach:
  1. Explicit scope name (user input or configuration)
  2. HTML parsing of the scripts page for available scope options
  3. API lookup via `sys_scope` table for scope identification
  4. Default to global scope when no scope options are available
- Scope matching supports exact names, canonical forms (special chars removed), and fuzzy substring matching.
- HTML parsing extracts the `ck` (cross-site request forgery token) for form submission security.
- Script output is captured from `<pre>` tags in the HTML response and displayed in the output channel.
- Common logging calls (`gs.info`, `gs.log`, `gs.warn`, `gs.error`, `gs.print`) are wrapped to ensure output visibility in VS Code.

Transport strategy:

- snHttpService provides createGotFetchTransport as the shared fetch-compatible transport.
- snHttpService also centralizes ServiceNow Table API URL construction for dynamic path segments such as table names, sys_ids, and update set ids.
- Pull/push/push-report/auth validation/background-script use that common transport path.
- This avoids behavior drift between commands and keeps timeout and response handling consistent.

Configuration security strategy:

- `.snsyncrc` is non-sensitive and stores only instance selector + sync settings.
- Auth data is persisted in Secret Storage.
- SnSyncConfigService.initialize sanitizes legacy auth fields (and any other unrecognized top-level keys) from `.snsyncrc`. This never touches or rewrites `settings` — invalid entries are reported to the user, not silently dropped (see below).

Sync settings validation strategy:

- SnSyncConfigService.getSyncSettings validates every raw `settings` entry from `.snsyncrc` (required `folder`/`table`/`key`, at least one valid `fields` entry, and no duplicate `fields[].extension` values that would cause pulled files to overwrite each other for the same record).
- Invalid entries are never silently dropped or rewritten to disk. If any entry is invalid, `getSyncSettings` throws `SnSyncConfigValidationError` (with a `folder`/`table`/reason per issue), and pull commands (`pull all files`, `pull table`, `pull by sys_id`, `pull current`) fail fast and surface the error via the normal command error path (category `validation`) instead of running with a partial/altered config.

## Key shared building blocks

- snCommandRuntime: workspace + message runtime abstraction
  - includes command-status registration wrapper (`registerCommandWithStatus`) to reduce repeated registration boilerplate
- snScopeDispatcherService: shared orchestrator quick-pick dispatch and error handling
- snScopedPullCommandService: shared scoped pull setup (settings/preferences/progress/index updates)
- snServiceFactory: extension-level composition root for service construction and reuse
- snFolderService: ensureDirectoryExists and clearDirectory
- hashService: normalized text hashing
- snPreferencesService: fallback-safe preference resolution
- snHttpService: instance URL normalization, auth header helpers, ServiceNow Table API URL construction, HTTP error normalization, shared got transport
- snStringService: reusable optional-string normalization
- snPullProgressService: shared pull callback for progress and index update capture
- snSyncConstants: command IDs, messages, defaults, ServiceNow constants

## Architectural diagram

```mermaid
flowchart TD
  EXT[extension.ts activate] --> CMD[Command Handlers]

  CMD --> INIT[sn: init]
  CMD --> AUTH[sn: auth]
  CMD --> AUTHCFG[sn: auth config]
  CMD --> AUTHV[sn: auth validate]
  CMD --> RESETSEL[sn: reset]
  CMD --> AUTHR[sn: reset auth]
  CMD --> OPEN[sn: open current in instance]
  CMD --> PULLSEL[sn: pull]
  CMD --> PULL[sn: pull all files]
  CMD --> PULLCUR[sn: pull current]
  CMD --> PULLTBL[sn: pull table]
  CMD --> PULLID[sn: pull by sys_id]
  CMD --> RESET[sn: reset index]
  CMD --> PUSHA[sn: push current]
  CMD --> PUSHM[sn: push modified]
  CMD --> PUSHR[sn: push report]
  EXT --> SB[SnStatusBarService]

  INIT --> CFG[SnSyncConfigService]
  AUTH --> AUTHCFG
  AUTH --> AUTHV
  RESETSEL --> AUTHR
  RESETSEL --> RESET
  AUTHCFG --> AUTHS[SnAuthService]
  AUTHV --> AUTHS
  AUTHR --> AUTHS
  OPEN --> AUTHS
  OPEN --> INDEX

  PULLSEL --> PULL
  PULLSEL --> PULLCUR
  PULLSEL --> PULLTBL
  PULLSEL --> PULLID

  PULL --> CFG
  PULL --> PULLS[SnPullService]
  PULL --> INDEX[SnSyncIndexService]
  PULL --> PREF[snPreferencesService]

  PULLCUR --> CFG
  PULLCUR --> PULLS
  PULLCUR --> INDEX
  PULLCUR --> PREF

  PULLTBL --> CFG
  PULLTBL --> PULLS
  PULLTBL --> INDEX
  PULLTBL --> PREF

  PULLID --> CFG
  PULLID --> PULLS
  PULLID --> INDEX
  PULLID --> PREF

  RESET --> INDEX

  PUSHA --> PUSHS[SnPushService]
  PUSHA --> INDEX

  PUSHM --> PUSHS
  PUSHM --> INDEX

  PUSHR --> REP[SnPushReportService]
  PUSHR --> INDEX

  SB --> CMD

  PULLS --> SN[ServiceNow API]
  PUSHS --> SN
  REP --> SN

  INDEX --> WS[VS Code workspaceState]
  AUTHS --> SEC[VS Code Secret Storage]
  CFG --> RC[.snsyncrc]
```

## Operational notes for developers

- The index is foundational for push safety. If index state is invalid, run `sn: reset`, choose `reset index`, then run a pull.
- Pull and push commands prioritize explicit conflict handling and safe remote writes.
- push modified resolves conflicts per file and still reduces redundant PATCH requests when multiple fields of the same record are modified.
- Command output messaging is centralized through constants to keep behavior predictable and testable.
