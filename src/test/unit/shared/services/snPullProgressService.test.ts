import * as assert from "assert";
import { SN_SYNC_MESSAGES } from "@shared/constants/snSyncConstants.js";
import {
  createPullFileWrittenHandler,
  reportPullRenameReconciliation,
} from "@shared/services/snPullProgressService.js";

suite("snPullProgressService", () => {
  test("createPullFileWrittenHandler reports progress and skips incomplete metadata", () => {
    const progressMessages: string[] = [];
    const indexUpdates: Array<{
      localPath: string;
      table: string;
      sysId: string;
      fieldName: string;
      baseHash: string;
    }> = [];

    const handler = createPullFileWrittenHandler(
      {
        report: ({ message }) => {
          if (message) {
            progressMessages.push(message);
          }
        },
      },
      indexUpdates,
    );

    handler({
      settingFolder: "widgets",
      fileName: "widget.html",
      localPath: "src/widgets/widget.html",
      table: "sp_widget",
      sysId: "abc",
      fieldName: "template",
      baseHash: "sha256:1",
    });

    // Missing sysId means the update is skipped, but progress still reports.
    handler({
      settingFolder: "widgets",
      fileName: "widget.css",
    });

    assert.strictEqual(progressMessages.length, 2);
    assert.deepStrictEqual(indexUpdates, [
      {
        localPath: "src/widgets/widget.html",
        table: "sp_widget",
        sysId: "abc",
        fieldName: "template",
        baseHash: "sha256:1",
      },
    ]);
  });

  test("reportPullRenameReconciliation shows nothing when there is nothing to report", () => {
    const shownInfos: string[] = [];

    reportPullRenameReconciliation(
      {
        showInformationMessage: async (message: string) => {
          shownInfos.push(message);
          return undefined;
        },
      },
      { cleanedLocalPaths: [], conflictedLocalPaths: [] },
    );

    assert.deepStrictEqual(shownInfos, []);
  });

  test("reportPullRenameReconciliation surfaces cleaned and conflicted paths", () => {
    const shownInfos: string[] = [];

    reportPullRenameReconciliation(
      {
        showInformationMessage: async (message: string) => {
          shownInfos.push(message);
          return undefined;
        },
      },
      {
        cleanedLocalPaths: ["src/old.js"],
        conflictedLocalPaths: ["src/other.js"],
      },
    );

    assert.deepStrictEqual(shownInfos, [
      `${SN_SYNC_MESSAGES.PULL_RENAME_CLEANUP_PREFIX} src/old.js`,
      `${SN_SYNC_MESSAGES.PULL_RENAME_CONFLICT_PREFIX} src/other.js`,
    ]);
  });
});
