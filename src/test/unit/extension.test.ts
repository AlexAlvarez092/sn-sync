import * as assert from "assert";
import * as vscode from "vscode";
import { activate, deactivate } from "@/extension.js";
import { SN_SYNC_COMMANDS } from "@shared/constants/snSyncConstants.js";

suite("extension activation", () => {
  // Regression coverage for #111: the pull/push dispatch tests in
  // snPullCommand.test.ts / snPushCommand.test.ts only assert that the right
  // command *string* was passed to a mocked executeCommand — they never
  // verified that string is genuinely wired up by extension.ts's real
  // activation, so a typo in SN_SYNC_COMMANDS or a missing registration call
  // in activate() would still "pass".
  //
  // This test calls the real activate() function directly against a fresh,
  // throwaway ExtensionContext with vscode.commands.registerCommand patched
  // to a recording fake (not the real VS Code registry). This deterministically
  // proves every SN_SYNC_COMMANDS.* id is actually registered by production
  // code, without depending on — or racing with — the test host's own
  // automatic activation (activationEvents: "workspaceContains:.snsyncrc"),
  // which happens at an unpredictable point in the suite and previously
  // caused a flaky "command already exists" CI failure when a prior version
  // of this coverage tried to re-register the real, already-claimed
  // production command ids directly.
  test("activate registers every SN_SYNC_COMMANDS id", () => {
    const registeredCommandIds: string[] = [];

    const commandsObject = vscode.commands as unknown as {
      registerCommand: (
        command: string,
        callback: (...args: unknown[]) => unknown,
      ) => vscode.Disposable;
    };
    const originalRegisterCommand = commandsObject.registerCommand;
    commandsObject.registerCommand = (command: string) => {
      registeredCommandIds.push(command);
      return new vscode.Disposable(() => undefined);
    };

    const context = {
      subscriptions: [] as vscode.Disposable[],
      workspaceState: {
        get: () => undefined,
        update: async () => undefined,
      },
    } as unknown as vscode.ExtensionContext;

    try {
      activate(context);
    } finally {
      commandsObject.registerCommand = originalRegisterCommand;
      for (const disposable of context.subscriptions) {
        disposable.dispose();
      }
    }

    for (const expected of Object.values(SN_SYNC_COMMANDS)) {
      assert.ok(
        registeredCommandIds.includes(expected),
        `Expected activate() to register "${expected}"`,
      );
    }
  });

  test("deactivate does not throw", () => {
    assert.doesNotThrow(() => deactivate());
  });
});
