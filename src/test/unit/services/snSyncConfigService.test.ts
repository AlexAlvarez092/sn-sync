import * as assert from "assert";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  SnSyncConfigService,
  SnSyncConfigValidationError,
} from "@services/snSyncConfigService.js";
import { SN_SYNC_PATHS } from "@shared/constants/snSyncConstants.js";
import {
  assertJsonFileEquals,
  withTempDir,
  writeJsonFile,
} from "@test/helpers/testRuntime.js";

const DEFAULT_SETTINGS = [
  {
    folder: "business_rules",
    table: "sys_script",
    query: "active=true",
    key: "name",
    subDirPattern: "<collection>/<when>",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "script_includes",
    table: "sys_script_include",
    query: "active=true",
    key: "api_name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "client_scripts",
    table: "sys_script_client",
    query: "active=true",
    key: "name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "ui_actions",
    table: "sys_ui_action",
    query: "active=true",
    key: "action_name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "acl_scripts",
    table: "sys_security_acl",
    query: "active=true^operation!=read",
    key: "name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "scheduled_jobs",
    table: "sysauto_script",
    query: "active=true",
    key: "name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "script_actions",
    table: "sysevent_script_action",
    query: "active=true",
    key: "name",
    fields: [{ extension: "js", field_name: "script" }],
  },
  {
    folder: "widgets",
    table: "sp_widget",
    query: "active=true",
    key: "id",
    fields: [
      { extension: "server.js", field_name: "script" },
      { extension: "client.js", field_name: "client_script" },
      { extension: "html", field_name: "template" },
      { extension: "scss", field_name: "css" },
    ],
  },
];

suite("snSyncConfigService", () => {
  test("creates .snsyncrc with defaults", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();

      await service.initialize(workspaceFolderUri);

      const rcConfigPath = getRcConfigPath(tempDir);
      await assertJsonFileEquals(rcConfigPath, {
        instance: "",
        settings: DEFAULT_SETTINGS,
      });
    });
  });

  test("does not overwrite existing rc values", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: "prod",
        settings: [
          {
            folder: "security_rules",
            table: "sys_security_acl",
            query: "active=true",
            key: "name",
            fields: [{ extension: "js", field_name: "script" }],
          },
        ],
      });

      await service.initialize(workspaceFolderUri);

      await assertJsonFileEquals(rcConfigPath, {
        instance: "prod",
        settings: [
          {
            folder: "security_rules",
            table: "sys_security_acl",
            query: "active=true",
            key: "name",
            fields: [{ extension: "js", field_name: "script" }],
          },
        ],
      });
    });
  });

  test("initialize strips legacy auth fields from rc config", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: "dev",
        instanceUrl: "https://dev1.service-now.com",
        auth: {
          bearer: "token123",
          userToken: "token-user",
          cookie: "JSESSIONID=abc",
        },
        settings: [
          {
            folder: "security_rules",
            table: "sys_security_acl",
            query: "active=true",
            key: "name",
            fields: [{ extension: "js", field_name: "script" }],
          },
        ],
      });

      await service.initialize(workspaceFolderUri);

      await assertJsonFileEquals(rcConfigPath, {
        instance: "dev",
        settings: [
          {
            folder: "security_rules",
            table: "sys_security_acl",
            query: "active=true",
            key: "name",
            fields: [{ extension: "js", field_name: "script" }],
          },
        ],
      });
    });
  });

  test("initialize falls back to defaults when non-string instance and non-array settings are present alongside legacy auth fields", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: 12345,
        auth: { bearer: "token123" },
        settings: "not-an-array",
      });

      await service.initialize(workspaceFolderUri);

      await assertJsonFileEquals(rcConfigPath, {
        instance: "",
        settings: [],
      });
    });
  });

  test("setInstanceName recovers from malformed rc json", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await fs.writeFile(rcConfigPath, "not-json", "utf-8");
      await service.setInstanceName(workspaceFolderUri, "recovered-instance");

      await assertJsonFileEquals(rcConfigPath, {
        instance: "recovered-instance",
        settings: [],
      });
    });
  });

  test("getInstanceName returns undefined when instance is empty", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();

      await service.initialize(workspaceFolderUri);

      const instanceName = await service.getInstanceName(workspaceFolderUri);
      assert.strictEqual(instanceName, undefined);
    });
  });

  test("getInstanceName returns trimmed instance value", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();

      await service.setInstanceName(workspaceFolderUri, "  dev-instance  ");

      const instanceName = await service.getInstanceName(workspaceFolderUri);
      assert.strictEqual(instanceName, "dev-instance");
    });
  });

  test("getSyncSettings parses normalized settings array", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: "",
        settings: [
          {
            folder: " business_rules ",
            table: " sys_script ",
            query: " active=true ",
            key: " name ",
            subDirPattern: " <collection>/<when> ",
            fields: [
              {
                extension: " js ",
                field_name: " script ",
              },
            ],
          },
        ],
      });

      const settings = await service.getSyncSettings(workspaceFolderUri);

      assert.deepStrictEqual(settings, [
        {
          folder: "business_rules",
          table: "sys_script",
          query: "active=true",
          key: "name",
          subDirPattern: "<collection>/<when>",
          fields: [
            {
              extension: "js",
              field_name: "script",
            },
          ],
        },
      ]);
    });
  });

  test("getSyncSettings ignores individual invalid field entries but keeps the setting when valid fields remain unique", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: "",
        settings: [
          {
            folder: "widgets",
            table: "sp_widget",
            key: "id",
            fields: [
              { extension: "", field_name: "script" },
              { extension: "js", field_name: "client_script" },
            ],
          },
        ],
      });

      const settings = await service.getSyncSettings(workspaceFolderUri);

      assert.deepStrictEqual(settings, [
        {
          folder: "widgets",
          table: "sp_widget",
          query: "",
          key: "id",
          fields: [{ extension: "js", field_name: "client_script" }],
        },
      ]);
    });
  });

  test("getSyncSettings returns empty array when rc json is malformed", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await fs.writeFile(rcConfigPath, "not-json", "utf-8");
      const malformedSettings =
        await service.getSyncSettings(workspaceFolderUri);
      assert.deepStrictEqual(malformedSettings, []);
    });
  });

  test("initialize ignores rc content that parses to a non-object JSON value", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await fs.writeFile(rcConfigPath, "[]", "utf-8");

      await service.initialize(workspaceFolderUri);

      const content = await fs.readFile(rcConfigPath, "utf-8");
      assert.strictEqual(content, "[]");
    });
  });

  test("getSyncSettings throws SnSyncConfigValidationError for invalid settings without rewriting .snsyncrc", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      const rawSettings = [
        {
          folder: "security_rules",
          table: "sys_security_acl",
          query: "active=true",
          key: "name",
          fields: "not-array",
        },
        {
          folder: "",
          table: "sys_script",
          query: "",
          key: "name",
          fields: [{ extension: "js", field_name: "script" }],
        },
        {
          folder: "no_table_folder",
          table: "",
          query: "",
          key: "name",
          fields: [{ extension: "js", field_name: "script" }],
        },
        {
          folder: "no_key_folder",
          table: "no_key_table",
          query: "",
          key: "",
          fields: [{ extension: "js", field_name: "script" }],
        },
        {
          folder: "",
          table: "",
          query: "",
          key: "name",
          fields: [{ extension: "js", field_name: "script" }],
        },
        {
          folder: "widgets",
          table: "sys_dictionary",
          query: "active=true",
          key: "name",
          fields: [
            { extension: "txt", field_name: "a" },
            { extension: "txt", field_name: "b" },
            { extension: "txt", field_name: "c" },
          ],
        },
      ];

      await writeJsonFile(rcConfigPath, {
        settings: rawSettings,
      });

      await assert.rejects(
        service.getSyncSettings(workspaceFolderUri),
        (error: unknown) => {
          assert.ok(error instanceof SnSyncConfigValidationError);
          assert.strictEqual(error.issues.length, 6);

          assert.strictEqual(error.issues[0].table, "sys_security_acl");
          assert.match(error.issues[0].reason, /no valid "fields" entries/);

          assert.strictEqual(error.issues[1].table, "sys_script");
          assert.match(error.issues[1].reason, /missing required "folder"/);

          assert.strictEqual(error.issues[2].folder, "no_table_folder");
          assert.strictEqual(error.issues[2].table, undefined);
          assert.match(error.issues[2].reason, /missing required "table"/);

          assert.strictEqual(error.issues[3].folder, "no_key_folder");
          assert.strictEqual(error.issues[3].table, "no_key_table");
          assert.match(error.issues[3].reason, /missing required "key"/);

          assert.strictEqual(error.issues[4].folder, undefined);
          assert.strictEqual(error.issues[4].table, undefined);
          assert.match(error.issues[4].reason, /missing required "folder"/);

          assert.strictEqual(error.issues[5].folder, "widgets");
          assert.strictEqual(error.issues[5].table, "sys_dictionary");
          assert.match(
            error.issues[5].reason,
            /duplicate output file names would be generated for key "name" \(extensions: txt, txt, txt\)/,
          );

          assert.match(
            error.message,
            /Invalid sync setting in \.snsyncrc for table "sys_script"/,
          );
          assert.match(
            error.message,
            /Invalid sync setting in \.snsyncrc for folder "no_table_folder"/,
          );
          assert.match(
            error.message,
            /Invalid sync setting in \.snsyncrc for an unnamed sync setting/,
          );
          assert.match(
            error.message,
            /Invalid sync setting in \.snsyncrc for table "sys_dictionary"/,
          );

          return true;
        },
      );

      // Invalid entries must remain untouched on disk — never silently
      // rewritten or dropped from .snsyncrc (see #99).
      await assertJsonFileEquals(rcConfigPath, {
        settings: rawSettings,
      });
    });
  });

  test("getSyncSettings returns empty when settings is not an array", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);

      await writeJsonFile(rcConfigPath, {
        instance: "",
        settings: {},
      });

      const settings = await service.getSyncSettings(workspaceFolderUri);
      assert.deepStrictEqual(settings, []);
    });
  });

  test("getPreferences uses vscode settings defaults when rc does not override them", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);
      const originalGetConfiguration = vscode.workspace.getConfiguration;

      await writeJsonFile(rcConfigPath, {
        instance: "",
        settings: [],
      });

      (vscode.workspace.getConfiguration as unknown as (
        section?: string,
        scope?: vscode.ConfigurationScope | null,
      ) => vscode.WorkspaceConfiguration) = () =>
        ({
          get: <T>(key: string) => {
            if (key === "rootDir") {
              return "app" as T;
            }

            if (key === "pull.clearBeforePull") {
              return "delete" as T;
            }

            if (key === "pull.skipEmptyFields") {
              return true as T;
            }

            return undefined as T;
          },
        }) as unknown as vscode.WorkspaceConfiguration;

      try {
        const preferences = await service.getPreferences(workspaceFolderUri);

        assert.deepStrictEqual(preferences, {
          rootDir: "app",
          pull: {
            clearBeforePull: "delete",
            skipEmptyFields: true,
          },
          auth: {
            allowCustomHosts: false,
            customHosts: [],
          },
        });
      } finally {
        (vscode.workspace
          .getConfiguration as unknown as typeof vscode.workspace.getConfiguration) =
          originalGetConfiguration;
      }
    });
  });

  test("getPreferences ignores rc preferences and uses vscode settings", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);
      const originalGetConfiguration = vscode.workspace.getConfiguration;

      await writeJsonFile(rcConfigPath, {
        instance: "",
        preferences: {
          rootDir: " packages ",
          pull: {
            clearBeforePull: "keep",
          },
        },
        settings: [],
      });

      (vscode.workspace.getConfiguration as unknown as (
        section?: string,
        scope?: vscode.ConfigurationScope | null,
      ) => vscode.WorkspaceConfiguration) = () =>
        ({
          get: <T>(key: string) => {
            if (key === "rootDir") {
              return "src-global" as T;
            }

            if (key === "pull.clearBeforePull") {
              return "invalid" as T;
            }

            return undefined as T;
          },
        }) as unknown as vscode.WorkspaceConfiguration;

      try {
        const preferences = await service.getPreferences(workspaceFolderUri);

        assert.deepStrictEqual(preferences, {
          rootDir: "src-global",
          pull: {
            clearBeforePull: "ask",
            skipEmptyFields: false,
          },
          auth: {
            allowCustomHosts: false,
            customHosts: [],
          },
        });
      } finally {
        (vscode.workspace
          .getConfiguration as unknown as typeof vscode.workspace.getConfiguration) =
          originalGetConfiguration;
      }
    });
  });

  test("getPreferences falls back to built-in defaults when rc and vscode settings are missing", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const rcConfigPath = getRcConfigPath(tempDir);
      const originalGetConfiguration = vscode.workspace.getConfiguration;

      await writeJsonFile(rcConfigPath, {
        instance: "",
        settings: [],
      });

      (vscode.workspace.getConfiguration as unknown as (
        section?: string,
        scope?: vscode.ConfigurationScope | null,
      ) => vscode.WorkspaceConfiguration) = () =>
        ({
          get: <T>() => undefined as T,
        }) as unknown as vscode.WorkspaceConfiguration;

      try {
        const preferences = await service.getPreferences(workspaceFolderUri);

        assert.deepStrictEqual(preferences, {
          rootDir: "src",
          pull: {
            clearBeforePull: "ask",
            skipEmptyFields: false,
          },
          auth: {
            allowCustomHosts: false,
            customHosts: [],
          },
        });
      } finally {
        (vscode.workspace
          .getConfiguration as unknown as typeof vscode.workspace.getConfiguration) =
          originalGetConfiguration;
      }
    });
  });

  test("getPreferences resolves auth host policy from vscode settings", async () => {
    await withTempDir("sn-sync-test-", async (tempDir) => {
      const workspaceFolderUri = vscode.Uri.file(tempDir);
      const service = new SnSyncConfigService();
      const originalGetConfiguration = vscode.workspace.getConfiguration;

      (vscode.workspace.getConfiguration as unknown as (
        section?: string,
        scope?: vscode.ConfigurationScope | null,
      ) => vscode.WorkspaceConfiguration) = () =>
        ({
          get: <T>(key: string) => {
            if (key === "auth.allowCustomHosts") {
              return true as T;
            }

            if (key === "auth.customHosts") {
              return [" SN.EXAMPLE.NET ", "", "internal.example"] as T;
            }

            return undefined as T;
          },
        }) as unknown as vscode.WorkspaceConfiguration;

      try {
        const preferences = await service.getPreferences(workspaceFolderUri);

        assert.deepStrictEqual(preferences.auth, {
          allowCustomHosts: true,
          customHosts: ["sn.example.net", "internal.example"],
        });
      } finally {
        (vscode.workspace
          .getConfiguration as unknown as typeof vscode.workspace.getConfiguration) =
          originalGetConfiguration;
      }
    });
  });
});

function getRcConfigPath(tempDir: string): string {
  return path.join(tempDir, SN_SYNC_PATHS.RC_FILE);
}
