export const SN_SYNC_MESSAGES = {
  NO_WORKSPACE: "No workspace folder found. Please open a folder in VS Code.",
  INIT_SUCCESS: "sn-sync initialized successfully.",
  INIT_INSTANCE_SKIPPED:
    "sn-sync initialized without instance name. Re-run 'sn: init' or run 'sn: auth' when ready.",
  INIT_FAILED_PREFIX: "Failed to initialize sn-sync:",
  AUTH_SCOPE_PROMPT: "Choose auth action",
  AUTH_SCOPE_CONFIG_LABEL: "configure auth",
  AUTH_SCOPE_VALIDATE_LABEL: "validate auth",
  AUTH_CANCELLED: "sn-sync auth cancelled.",
  AUTH_FAILED_PREFIX: "Failed to save sn-sync auth:",
  AUTH_CONFIG_CANCELLED: "sn-sync auth config cancelled.",
  AUTH_CONFIG_SUCCESS: "sn-sync auth config saved successfully.",
  AUTH_CONFIG_FAILED_PREFIX: "Failed to save sn-sync auth config:",
  AUTH_NOT_CONFIGURED: "No saved sn-sync auth found. Run 'sn: auth' first.",
  AUTH_INVALID_INSTANCE_URL_PREFIX: "Invalid ServiceNow instance URL:",
  AUTH_INVALID_CREDENTIALS:
    "ServiceNow rejected the authentication details. Verify your auth configuration and try again.",
  AUTH_OAUTH_OPEN_BROWSER_INFO:
    "Opening browser to complete ServiceNow OAuth login.",
  AUTH_OAUTH_REAUTH_REQUIRED:
    "OAuth token is expired and cannot be refreshed. Run 'sn: auth' and choose oauth again.",
  AUTH_OAUTH_TOKEN_EXCHANGE_FAILED_PREFIX:
    "Failed to complete OAuth token exchange:",
  AUTH_OAUTH_TOKEN_REFRESH_FAILED_PREFIX: "Failed to refresh OAuth token:",
  AUTH_VALIDATE_SUCCESS: "ServiceNow login validated successfully.",
  AUTH_VALIDATE_FAILED_PREFIX: "Failed to validate ServiceNow login:",
  AUTH_VALIDATE_HTTP_STATUS_PREFIX:
    "ServiceNow login validation failed with status:",
  AUTH_VALIDATE_NETWORK_ERROR_PREFIX:
    "ServiceNow login validation failed before receiving a response:",
  RESET_SCOPE_PROMPT: "Choose reset action",
  RESET_SCOPE_AUTH_LABEL: "reset auth",
  RESET_SCOPE_INDEX_LABEL: "reset index",
  RESET_CANCELLED: "sn-sync reset cancelled.",
  RESET_FAILED_PREFIX: "Failed to run reset command:",
  RESET_AUTH_SUCCESS: "sn-sync auth reset completed.",
  RESET_AUTH_FAILED_PREFIX: "Failed to reset sn-sync auth:",
  RESET_AUTH_CONFIRM_PROMPT:
    "This will delete the active auth secret. Continue?",
  RESET_AUTH_CONFIRM_ACTION: "Delete auth",
  RESET_AUTH_CANCELLED: "sn-sync reset auth cancelled.",
  RUN_BACKGROUND_SCRIPT_CANCELLED: "sn-sync run background script cancelled.",
  RUN_BACKGROUND_SCRIPT_CONFIRM_ACTION: "Run script",
  RUN_BACKGROUND_SCRIPT_EMPTY_FILE:
    "Selected script file is empty. Add script content and try again.",
  RUN_BACKGROUND_SCRIPT_INVALID_LANGUAGE:
    "Active editor must be a JavaScript/TypeScript script file.",
  RUN_BACKGROUND_SCRIPT_PANEL_TITLE: "Scripts Background result",
  RUN_BACKGROUND_SCRIPT_SUCCESS: "sn-sync background script completed.",
  RUN_BACKGROUND_SCRIPT_FAILED_PREFIX:
    "Failed to run ServiceNow background script:",
  OPEN_CURRENT_NO_EDITOR:
    "No active file found. Open a file from this workspace and try again.",
  OPEN_CURRENT_NOT_INDEXED:
    "Active file is not indexed. Run 'sn: pull all files' or 'sn: pull by sys_id' first.",
  OPEN_CURRENT_OPEN_FAILED: "Failed to open record in external browser.",
  OPEN_CURRENT_SUCCESS_PREFIX: "Opened ServiceNow record:",
  OPEN_CURRENT_FAILED_PREFIX:
    "Failed to open current file in ServiceNow instance:",
  SN_REQUEST_HTTP_STATUS_PREFIX: "ServiceNow data request failed with status:",
  SN_REQUEST_INVALID_PATH_SEGMENT_PREFIX:
    "Invalid ServiceNow request path segment:",
  WORKSPACE_PATH_INVALID_PREFIX: "Invalid workspace path fragment:",
  WORKSPACE_PATH_OUTSIDE_WORKSPACE_PREFIX:
    "Resolved workspace path escapes workspace folder:",
  PULL_PROGRESS_TITLE: "Pulling scripts from ServiceNow...",
  PULL_NO_SETTINGS:
    "No sync settings found in extension config. Nothing to pull.",
  PULL_SCOPE_PROMPT: "Choose pull scope",
  PULL_SCOPE_ALL_FILES_LABEL: "all files",
  PULL_SCOPE_CURRENT_FILE_LABEL: "current file",
  PULL_SCOPE_TABLE_LABEL: "table",
  PULL_SCOPE_BY_SYS_ID_LABEL: "by sys_id",
  PULL_CANCELLED: "sn-sync pull cancelled.",
  PULL_FAILED_PREFIX: "Failed to run pull command:",
  PULL_CURRENT_NO_EDITOR:
    "No current file found. Open a file from this workspace and try again.",
  PULL_CURRENT_NOT_INDEXED:
    "Current file is not indexed. Run 'sn: pull all files' or 'sn: pull by sys_id' first.",
  PULL_CURRENT_SUCCESS_PREFIX: "sn-sync pull current completed.",
  PULL_CURRENT_FAILED_PREFIX: "Failed to pull current file from ServiceNow:",
  PULL_TABLE_PROMPT: "Select table to pull",
  PULL_TABLE_CANCELLED: "sn-sync pull table cancelled.",
  PULL_TABLE_SUCCESS_PREFIX: "sn-sync pull table completed.",
  PULL_TABLE_FAILED_PREFIX: "Failed to pull table from ServiceNow:",
  PULL_BY_SYS_ID_TABLE_PROMPT: "Select table to pull by sys_id",
  PULL_BY_SYS_ID_CANCELLED: "sn-sync pull by sys_id cancelled.",
  PULL_BY_SYS_ID_INVALID_SYS_ID: "A valid sys_id is required.",
  PULL_BY_SYS_ID_SUCCESS_PREFIX: "sn-sync pull by sys_id completed.",
  PULL_BY_SYS_ID_FAILED_PREFIX:
    "Failed to pull record by sys_id from ServiceNow:",
  PULL_DUPLICATE_OUTPUT_FILE_PREFIX:
    "Duplicate output file name detected in sync setting:",
  PULL_RENAME_CLEANUP_PREFIX:
    "sn-sync: removed orphaned file(s) left by a remote rename:",
  PULL_RENAME_CONFLICT_PREFIX:
    "sn-sync: kept local changes instead of deleting renamed record file(s) — resolve manually:",
  RESET_INDEX_SUCCESS: "sn-sync index reset completed.",
  RESET_INDEX_FAILED_PREFIX: "Failed to reset sn-sync index:",
  RESET_INDEX_CONFIRM_PROMPT: "This will clear the local sync index. Continue?",
  RESET_INDEX_CONFIRM_ACTION: "Clear index",
  RESET_INDEX_CANCELLED: "sn-sync reset index cancelled.",
  PULL_ALL_FILES_CLEAR_SRC_PROMPT:
    "Clear src before pull all files to avoid stale local files?",
  PULL_ALL_FILES_CLEAR_SRC_SKIP_ACTION: "Keep src",
  PULL_ALL_FILES_SUCCESS_PREFIX: "sn-sync pull all files completed.",
  PULL_ALL_FILES_FAILED_PREFIX: "Failed to pull all files from ServiceNow:",
  PUSH_PROGRESS_TITLE: "Pushing scripts to ServiceNow...",
  PUSH_CURRENT_NO_EDITOR:
    "No current file found. Open a file from this workspace and try again.",
  PUSH_CURRENT_NOT_INDEXED:
    "Current file is not indexed. Run 'sn: pull all files' or 'sn: pull by sys_id' first.",
  PUSH_CURRENT_NO_LOCAL_CHANGES:
    "No local changes detected for the current file.",
  PUSH_CURRENT_CONFLICT_PREFIX:
    "Push aborted: remote conflicts detected for current file. No files were uploaded:",
  PUSH_CURRENT_SAVE_FAILED:
    "Failed to save the current file before pushing. Resolve any save errors and try again.",
  PUSH_CURRENT_SUCCESS: "sn-sync push current completed.",
  PUSH_CURRENT_FAILED_PREFIX: "Failed to push current file to ServiceNow:",
  PUSH_SCOPE_PROMPT: "Choose push scope",
  PUSH_SCOPE_ALL_FILES_LABEL: "all files",
  PUSH_SCOPE_CURRENT_FILE_LABEL: "current file",
  PUSH_SCOPE_REPORT_LABEL: "report",
  PUSH_CANCELLED: "sn-sync push cancelled.",
  PUSH_FAILED_PREFIX: "Failed to run push command:",
  PUSH_MODIFIED_NO_LOCAL_CHANGES: "No modified local files detected to push.",
  PUSH_REPORT_NO_LOCAL_CHANGES: "No modified local files detected to report.",
  PUSH_REPORT_TITLE: "Generating push report...",
  PUSH_REPORT_SUCCESS: "sn-sync push report generated.",
  PUSH_REPORT_FAILED_PREFIX: "Failed to generate push report:",
  PUSH_REPORT_NO_UPDATE_SET: "(none found)",
  PUSH_REPORT_RECORD_NOT_FOUND_NOTE: "Record not found in instance (404).",
  PUSH_REPORT_RECORD_RESOLUTION_FAILED_NOTE_PREFIX:
    "Record metadata could not be resolved:",
  PUSH_REPORT_UPDATE_SET_TABLE_UNAVAILABLE_NOTE:
    "Update set table is not available (404).",
  PUSH_REPORT_UPDATE_SET_RESOLUTION_FAILED_NOTE_PREFIX:
    "Update set metadata could not be resolved:",
  PUSH_MODIFIED_CONFLICTS_PREFIX:
    "Push aborted: remote conflicts detected. No files were uploaded.",
  PUSH_MODIFIED_SUCCESS_PREFIX: "sn-sync push modified completed.",
  PUSH_MODIFIED_FAILED_PREFIX: "Failed to push modified files to ServiceNow:",
  CLEAR_SRC_CONFIRM_ACTION: "Clear src",
  COMMAND_ALREADY_RUNNING:
    "sn-sync: another command is already running, please wait for it to finish.",
  HELP_OPEN_FAILED: "Failed to open sn-sync documentation in browser.",
  HELP_SUCCESS: "sn-sync documentation opened in browser.",
  HELP_FAILED_PREFIX: "Failed to open sn-sync help:",
} as const;
