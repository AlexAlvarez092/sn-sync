export type SnPullClearBeforePull = "ask" | "delete" | "keep";

export interface SnSyncResolvedAuthPreferences {
  allowCustomHosts: boolean;
  customHosts: string[];
}

export interface SnSyncResolvedPreferences {
  rootDir: string;
  pull: {
    clearBeforePull: SnPullClearBeforePull;
    skipEmptyFields: boolean;
  };
  auth: SnSyncResolvedAuthPreferences;
}

export interface ExtensionConfigField {
  extension: string;
  field_name: string;
}

export interface ExtensionConfigSetting {
  folder: string;
  table: string;
  query: string;
  key: string;
  fields: ExtensionConfigField[];
  subDirPattern?: string;
}

export interface SnSyncSettingValidationIssue {
  folder?: string;
  table?: string;
  reason: string;
}

export interface InstanceConfig {
  instance: string;
}

export interface ExtensionConfig {
  settings?: ExtensionConfigSetting[];
}
