import * as vscode from "vscode";
import {
  type ExtensionConfigField,
  type ExtensionConfigSetting,
  type InstanceConfig,
  type SnPullClearBeforePull,
  type SnSyncResolvedPreferences,
  type SnSyncSettingValidationIssue,
} from "@shared/models/config.js";
import {
  SN_SYNC_DEFAULTS,
  SN_SYNC_PATHS,
} from "@shared/constants/snSyncConstants.js";
import { ensureJsonFile } from "@shared/services/jsonFileService.js";
import { getSnSyncPaths } from "@shared/services/snSyncPathService.js";
import { normalizeOptionalString } from "@shared/services/snStringService.js";

interface SnSyncRcConfig extends InstanceConfig {
  settings: ExtensionConfigSetting[];
}

// Only these top-level keys are allowed to persist in .snsyncrc. Anything
// else (for example legacy auth fields such as `auth`/`instanceUrl`) is
// stripped for security reasons. `settings` itself is never rewritten here —
// see SnSyncConfigValidationError for how invalid entries are reported
// instead of silently dropped.
const ALLOWED_RC_KEYS = new Set(["instance", "settings"]);

export class SnSyncConfigValidationError extends Error {
  public readonly issues: SnSyncSettingValidationIssue[];

  constructor(issues: SnSyncSettingValidationIssue[]) {
    super(
      issues.map((issue) => formatValidationIssueMessage(issue)).join("\n"),
    );
    this.name = "SnSyncConfigValidationError";
    this.issues = issues;
  }
}

function formatValidationIssueMessage(
  issue: SnSyncSettingValidationIssue,
): string {
  const location = issue.table
    ? `for table "${issue.table}"`
    : issue.folder
      ? `for folder "${issue.folder}"`
      : "for an unnamed sync setting";

  return `Invalid sync setting in ${SN_SYNC_PATHS.RC_FILE} ${location}: ${issue.reason}`;
}

export class SnSyncConfigService {
  public async initialize(workspaceFolderUri: vscode.Uri): Promise<void> {
    const { rcConfigUri } = getSnSyncPaths(workspaceFolderUri);

    await ensureJsonFile(rcConfigUri, {
      instance: "",
      settings: SN_SYNC_DEFAULTS.SETTINGS,
    } satisfies SnSyncRcConfig);

    await this.sanitizeLegacyAuthFields(rcConfigUri);
  }

  // Enforce security policy by stripping legacy auth fields (and any other
  // unrecognized top-level keys) from rc files. This never touches or
  // rewrites `settings` — invalid setting entries are reported to the user
  // instead of being silently normalized away (see #99).
  private async sanitizeLegacyAuthFields(
    rcConfigUri: vscode.Uri,
  ): Promise<void> {
    let raw: Record<string, unknown>;

    try {
      const fileContent = await vscode.workspace.fs.readFile(rcConfigUri);
      raw = JSON.parse(new TextDecoder().decode(fileContent)) as Record<
        string,
        unknown
      >;
    } catch {
      return;
    }

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return;
    }

    const hasDisallowedKeys = Object.keys(raw).some(
      (key) => !ALLOWED_RC_KEYS.has(key),
    );

    if (!hasDisallowedKeys) {
      return;
    }

    const sanitizedConfig: SnSyncRcConfig = {
      instance: typeof raw.instance === "string" ? raw.instance : "",
      settings: Array.isArray(raw.settings)
        ? (raw.settings as ExtensionConfigSetting[])
        : [],
    };

    await this.writeConfig(rcConfigUri, sanitizedConfig);
  }

  public async getPreferences(
    workspaceFolderUri: vscode.Uri,
  ): Promise<SnSyncResolvedPreferences> {
    await this.initialize(workspaceFolderUri);

    const vscodeConfig = vscode.workspace.getConfiguration(
      "sn-sync",
      workspaceFolderUri,
    );

    return {
      rootDir:
        this.normalizeString(vscodeConfig.get<string>("rootDir")) ??
        SN_SYNC_DEFAULTS.ROOT_DIR,
      pull: {
        clearBeforePull:
          this.normalizePullClearBeforePull(
            vscodeConfig.get<string>("pull.clearBeforePull"),
          ) ?? SN_SYNC_DEFAULTS.CLEAR_BEFORE_PULL,
        skipEmptyFields:
          vscodeConfig.get<boolean>("pull.skipEmptyFields") ??
          SN_SYNC_DEFAULTS.SKIP_EMPTY_FIELDS,
      },
      auth: {
        allowCustomHosts:
          vscodeConfig.get<boolean>("auth.allowCustomHosts") ??
          SN_SYNC_DEFAULTS.AUTH_ALLOW_CUSTOM_HOSTS,
        customHosts:
          this.normalizeCustomHosts(
            vscodeConfig.get<string[]>("auth.customHosts"),
          ) ?? SN_SYNC_DEFAULTS.AUTH_CUSTOM_HOSTS,
      },
    };
  }

  public async setInstanceName(
    workspaceFolderUri: vscode.Uri,
    instanceName: string,
  ): Promise<void> {
    await this.initialize(workspaceFolderUri);

    const { rcConfigUri } = getSnSyncPaths(workspaceFolderUri);
    const config = await this.readConfig(rcConfigUri);
    const updatedConfig: SnSyncRcConfig = {
      ...config,
      instance: instanceName,
    };

    await this.writeConfig(rcConfigUri, updatedConfig);
  }

  public async getInstanceName(
    workspaceFolderUri: vscode.Uri,
  ): Promise<string | undefined> {
    const { rcConfigUri } = getSnSyncPaths(workspaceFolderUri);
    const config = await this.readConfig(rcConfigUri);
    const instanceName = config.instance.trim();

    if (!instanceName) {
      return undefined;
    }

    return instanceName;
  }

  // Validates every raw setting entry and throws SnSyncConfigValidationError
  // if any entry is invalid, instead of silently dropping it. Callers (pull
  // commands) must fail fast and surface the error to the user — see #99.
  public async getSyncSettings(
    workspaceFolderUri: vscode.Uri,
  ): Promise<ExtensionConfigSetting[]> {
    await this.initialize(workspaceFolderUri);

    const { rcConfigUri } = getSnSyncPaths(workspaceFolderUri);
    const config = await this.readConfig(rcConfigUri);

    const settings: ExtensionConfigSetting[] = [];
    const issues: SnSyncSettingValidationIssue[] = [];

    for (const rawSetting of config.settings) {
      const result = this.validateSyncSetting(rawSetting);

      if ("issue" in result) {
        issues.push(result.issue);
      } else {
        settings.push(result.setting);
      }
    }

    if (issues.length > 0) {
      throw new SnSyncConfigValidationError(issues);
    }

    return settings;
  }

  private async readConfig(rcConfigUri: vscode.Uri): Promise<SnSyncRcConfig> {
    try {
      const fileContent = await vscode.workspace.fs.readFile(rcConfigUri);
      const parsed = JSON.parse(
        new TextDecoder().decode(fileContent),
      ) as Partial<SnSyncRcConfig>;

      return {
        instance: parsed.instance ?? "",
        settings: Array.isArray(parsed.settings) ? parsed.settings : [],
      };
    } catch {
      return {
        instance: "",
        settings: [],
      };
    }
  }

  private async writeConfig(
    rcConfigUri: vscode.Uri,
    config: SnSyncRcConfig,
  ): Promise<void> {
    await vscode.workspace.fs.writeFile(
      rcConfigUri,
      new TextEncoder().encode(JSON.stringify(config, null, 2)),
    );
  }

  private validateSyncSetting(
    setting: ExtensionConfigSetting,
  ):
    | { setting: ExtensionConfigSetting }
    | { issue: SnSyncSettingValidationIssue } {
    const folder = this.normalizeString(setting?.folder);
    const table = this.normalizeString(setting?.table);
    const query = this.normalizeString(setting?.query, true);
    const key = this.normalizeString(setting?.key);
    const fields = this.normalizeSyncFields(setting?.fields);
    const subDirPattern = this.normalizeString(setting?.subDirPattern, true);

    if (!folder) {
      return {
        issue: {
          table,
          reason:
            'missing required "folder" value. Add a non-empty "folder" to this setting.',
        },
      };
    }

    if (!table) {
      return {
        issue: {
          folder,
          reason:
            'missing required "table" value. Add a non-empty "table" to this setting.',
        },
      };
    }

    if (key === undefined) {
      return {
        issue: {
          folder,
          table,
          reason:
            'missing required "key" value. Add a non-empty "key" (the field used to name output files) to this setting.',
        },
      };
    }

    if (fields.length === 0) {
      return {
        issue: {
          folder,
          table,
          reason:
            'no valid "fields" entries were found. Each entry needs a non-empty "extension" and "field_name".',
        },
      };
    }

    if (this.hasDuplicateFieldExtensions(fields)) {
      return {
        issue: {
          folder,
          table,
          reason: `duplicate output file names would be generated for key "${key}" (extensions: ${fields
            .map((field) => field.extension)
            .join(", ")}). Give each field a unique "extension" so pulled files do not overwrite each other.`,
        },
      };
    }

    return {
      setting: {
        folder,
        table,
        query: query ?? "",
        key,
        fields,
        ...(subDirPattern ? { subDirPattern } : {}),
      },
    };
  }

  private normalizeSyncFields(
    fields: ExtensionConfigField[],
  ): ExtensionConfigField[] {
    if (!Array.isArray(fields)) {
      return [];
    }

    return fields
      .map((field) => {
        const extension = this.normalizeString(field.extension);
        const fieldName = this.normalizeString(field.field_name);

        if (!extension || !fieldName) {
          return undefined;
        }

        return {
          extension,
          field_name: fieldName,
        } satisfies ExtensionConfigField;
      })
      .filter((field): field is ExtensionConfigField => Boolean(field));
  }

  private normalizePullClearBeforePull(
    value: string | undefined,
  ): SnPullClearBeforePull | undefined {
    if (value === "ask" || value === "delete" || value === "keep") {
      return value;
    }

    return undefined;
  }

  private normalizeString(
    value: string | undefined,
    allowEmpty = false,
  ): string | undefined {
    return normalizeOptionalString(value, allowEmpty);
  }

  private normalizeCustomHosts(
    value: string[] | undefined,
  ): string[] | undefined {
    if (!Array.isArray(value)) {
      return undefined;
    }

    return value
      .map((host) => this.normalizeString(host))
      .filter((host): host is string => Boolean(host))
      .map((host) => host.toLowerCase());
  }

  private hasDuplicateFieldExtensions(fields: ExtensionConfigField[]): boolean {
    const seenExtensions = new Set<string>();

    for (const field of fields) {
      const normalizedExtension = field.extension.toLowerCase();
      if (seenExtensions.has(normalizedExtension)) {
        return true;
      }

      seenExtensions.add(normalizedExtension);
    }

    return false;
  }
}
