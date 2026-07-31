import * as assert from "assert";
import * as vscode from "vscode";
import {
  defaultBaseRuntime,
  registerCommandWithStatus,
  runWithCommandStatus,
  showPrefixedCommandError,
} from "@shared/services/snCommandRuntime.js";
import { SN_SYNC_MESSAGES } from "@shared/constants/snSyncConstants.js";

suite("snCommandRuntime", () => {
  test("resolves workspace from active editor when available", () => {
    const workspaceUri = vscode.Uri.file("/tmp/runtime-active-workspace");
    const activeFileUri = vscode.Uri.file(
      "/tmp/runtime-active-workspace/src/a.ts",
    );

    const windowObject = vscode.window as unknown as {
      activeTextEditor: vscode.TextEditor | undefined;
    };
    const workspaceObject = vscode.workspace as unknown as {
      getWorkspaceFolder: (
        uri: vscode.Uri,
      ) => vscode.WorkspaceFolder | undefined;
    };

    const originalEditorDescriptor = Object.getOwnPropertyDescriptor(
      vscode.window,
      "activeTextEditor",
    );
    const originalGetWorkspaceFolder = workspaceObject.getWorkspaceFolder;

    Object.defineProperty(vscode.window, "activeTextEditor", {
      configurable: true,
      value: {
        document: {
          uri: activeFileUri,
        },
      } as unknown as vscode.TextEditor,
    });

    workspaceObject.getWorkspaceFolder = (_uri: vscode.Uri) => ({
      uri: workspaceUri,
      name: "runtime-active-workspace",
      index: 0,
    });

    try {
      const resolved = defaultBaseRuntime.getWorkspaceFolderUri();
      assert.strictEqual(resolved?.toString(), workspaceUri.toString());
    } finally {
      workspaceObject.getWorkspaceFolder = originalGetWorkspaceFolder;

      if (originalEditorDescriptor) {
        Object.defineProperty(
          vscode.window,
          "activeTextEditor",
          originalEditorDescriptor,
        );
      } else {
        windowObject.activeTextEditor = undefined;
      }
    }
  });

  test("shows Unknown error for non-Error values in prefixed fallback mode", async () => {
    const shownErrors: string[] = [];

    showPrefixedCommandError(
      {
        getWorkspaceFolderUri: () => undefined,
        showErrorMessage: async (message: string) => {
          shownErrors.push(message);
          return undefined;
        },
        showInformationMessage: async () => undefined,
      },
      "Prefix:",
      "plain-text-error",
    );

    await Promise.resolve();
    assert.deepStrictEqual(shownErrors, ["Prefix: Unknown error"]);
  });

  test("shows Error message for Error instances in prefixed fallback mode", async () => {
    const shownErrors: string[] = [];

    showPrefixedCommandError(
      {
        getWorkspaceFolderUri: () => undefined,
        showErrorMessage: async (message: string) => {
          shownErrors.push(message);
          return undefined;
        },
        showInformationMessage: async () => undefined,
      },
      "Prefix:",
      new Error("boom"),
    );

    await Promise.resolve();
    assert.deepStrictEqual(shownErrors, ["Prefix: boom"]);
  });

  test("runWithCommandStatus shows custom status for long-running task", async () => {
    const windowObject = vscode.window as unknown as {
      setStatusBarMessage: (text: string) => vscode.Disposable;
    };
    const originalSetStatusBarMessage = windowObject.setStatusBarMessage;
    const shownMessages: string[] = [];
    let disposedCount = 0;

    windowObject.setStatusBarMessage = ((text: string) => {
      shownMessages.push(text);
      return {
        dispose: () => {
          disposedCount += 1;
        },
      };
    }) as typeof windowObject.setStatusBarMessage;

    try {
      await runWithCommandStatus(
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
          return undefined;
        },
        {
          message: "sn-sync: custom message...",
          debounceMs: 5,
        },
      );
    } finally {
      windowObject.setStatusBarMessage = originalSetStatusBarMessage;
    }

    assert.deepStrictEqual(shownMessages, [
      "$(sync~spin) sn-sync: custom message...",
    ]);
    assert.strictEqual(disposedCount, 1);
  });

  test("runWithCommandStatus skips status for very fast task due to debounce", async () => {
    const windowObject = vscode.window as unknown as {
      setStatusBarMessage: (text: string) => vscode.Disposable;
    };
    const originalSetStatusBarMessage = windowObject.setStatusBarMessage;
    const shownMessages: string[] = [];

    windowObject.setStatusBarMessage = ((text: string) => {
      shownMessages.push(text);
      return {
        dispose: () => undefined,
      };
    }) as typeof windowObject.setStatusBarMessage;

    try {
      await runWithCommandStatus(async () => undefined, {
        message: "sn-sync: should-not-render...",
        debounceMs: 30,
      });
    } finally {
      windowObject.setStatusBarMessage = originalSetStatusBarMessage;
    }

    assert.deepStrictEqual(shownMessages, []);
  });

  test("runWithCommandStatus uses default status message when options message is omitted", async () => {
    const windowObject = vscode.window as unknown as {
      setStatusBarMessage: (text: string) => vscode.Disposable;
    };
    const originalSetStatusBarMessage = windowObject.setStatusBarMessage;
    const shownMessages: string[] = [];

    windowObject.setStatusBarMessage = ((text: string) => {
      shownMessages.push(text);
      return {
        dispose: () => undefined,
      };
    }) as typeof windowObject.setStatusBarMessage;

    try {
      await runWithCommandStatus(
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return undefined;
        },
        {
          debounceMs: 0,
        },
      );
    } finally {
      windowObject.setStatusBarMessage = originalSetStatusBarMessage;
    }

    assert.deepStrictEqual(shownMessages, [
      "$(sync~spin) sn-sync: running command...",
    ]);
  });

  test("registerCommandWithStatus blocks a second command while the first is running", async () => {
    const windowObject = vscode.window as unknown as {
      showWarningMessage: (message: string) => Thenable<string | undefined>;
    };
    const originalShowWarningMessage = windowObject.showWarningMessage;
    const warnings: string[] = [];
    windowObject.showWarningMessage = ((message: string) => {
      warnings.push(message);
      return Promise.resolve(undefined);
    }) as typeof windowObject.showWarningMessage;

    let firstRunCount = 0;
    let secondRunCount = 0;

    try {
      const [firstCallback, secondCallback] = withCapturedRegisterCommand(
        2,
        () => {
          registerCommandWithStatus({
            context: fakeContext(),
            commandId: "sn-sync.test.concurrent-first",
            task: async () => {
              firstRunCount += 1;
              await new Promise((resolve) => setTimeout(resolve, 30));
            },
          });

          registerCommandWithStatus({
            context: fakeContext(),
            commandId: "sn-sync.test.concurrent-second",
            task: async () => {
              secondRunCount += 1;
            },
          });
        },
      );

      const firstExecution = Promise.resolve(firstCallback());
      // Give the first command time to acquire the lock before the second fires.
      await new Promise((resolve) => setTimeout(resolve, 5));

      await secondCallback();
      await firstExecution;
    } finally {
      windowObject.showWarningMessage = originalShowWarningMessage;
    }

    assert.strictEqual(firstRunCount, 1);
    assert.strictEqual(secondRunCount, 0);
    assert.deepStrictEqual(warnings, [SN_SYNC_MESSAGES.COMMAND_ALREADY_RUNNING]);
  });

  test("registerCommandWithStatus releases the lock after a command finishes successfully", async () => {
    let runCount = 0;

    const [callback] = withCapturedRegisterCommand(1, () => {
      registerCommandWithStatus({
        context: fakeContext(),
        commandId: "sn-sync.test.lock-release-success",
        task: async () => {
          runCount += 1;
        },
      });
    });

    await callback();
    await callback();

    assert.strictEqual(runCount, 2);
  });

  test("registerCommandWithStatus releases the lock after a command throws", async () => {
    let runCount = 0;

    const [callback] = withCapturedRegisterCommand(1, () => {
      registerCommandWithStatus({
        context: fakeContext(),
        commandId: "sn-sync.test.lock-release-failure",
        task: async () => {
          runCount += 1;
          if (runCount === 1) {
            throw new Error("boom");
          }
        },
      });
    });

    await assert.rejects(Promise.resolve(callback()), /boom/);
    // A second invocation must run (not be blocked), proving the lock was
    // released even though the first invocation threw.
    await callback();

    assert.strictEqual(runCount, 2);
  });

  test("registerCommandWithStatus allows a nested command invoked via vscode.commands.executeCommand from within a running command", async () => {
    // Regression test for #107: dispatcher commands like `sn: pull`/`sn: push`
    // invoke a nested sn-sync command through the real
    // vscode.commands.executeCommand dispatch (not a captured/mocked
    // callback) while already holding the lock. The nested command must run
    // instead of being blocked as "another command is already running".
    const outerCommandId = "sn-sync.test.nested-lock-outer";
    const innerCommandId = "sn-sync.test.nested-lock-inner";

    const windowObject = vscode.window as unknown as {
      showWarningMessage: (message: string) => Thenable<string | undefined>;
    };
    const originalShowWarningMessage = windowObject.showWarningMessage;
    const warnings: string[] = [];
    windowObject.showWarningMessage = ((message: string) => {
      warnings.push(message);
      return Promise.resolve(undefined);
    }) as typeof windowObject.showWarningMessage;

    let innerRunCount = 0;
    const disposables: vscode.Disposable[] = [];

    try {
      registerCommandWithStatus({
        context: { subscriptions: disposables } as vscode.ExtensionContext,
        commandId: outerCommandId,
        task: async () => {
          await vscode.commands.executeCommand(innerCommandId);
        },
      });

      registerCommandWithStatus({
        context: { subscriptions: disposables } as vscode.ExtensionContext,
        commandId: innerCommandId,
        task: async () => {
          innerRunCount += 1;
        },
      });

      await vscode.commands.executeCommand(outerCommandId);
    } finally {
      windowObject.showWarningMessage = originalShowWarningMessage;
      for (const disposable of disposables) {
        disposable.dispose();
      }
    }

    assert.strictEqual(innerRunCount, 1);
    assert.deepStrictEqual(warnings, []);
  });
});

function fakeContext(): vscode.ExtensionContext {
  return {
    subscriptions: [] as vscode.Disposable[],
  } as unknown as vscode.ExtensionContext;
}

/**
 * Patches vscode.commands.registerCommand for the duration of `run()` so
 * that registration callbacks are captured directly instead of routed
 * through the real VS Code command-dispatch RPC layer. This lets tests
 * invoke the callback synchronously and observe rejections without the
 * extension host's own error handling/logging interfering with assertions.
 */
function withCapturedRegisterCommand(
  expectedCount: number,
  run: () => void,
): Array<() => unknown> {
  const commandsObject = vscode.commands as unknown as {
    registerCommand: (
      command: string,
      callback: (...args: unknown[]) => unknown,
    ) => vscode.Disposable;
  };
  const originalRegisterCommand = commandsObject.registerCommand;
  const callbacks: Array<() => unknown> = [];

  commandsObject.registerCommand = (
    _command: string,
    callback: (...args: unknown[]) => unknown,
  ) => {
    callbacks.push(callback);
    return new vscode.Disposable(() => undefined);
  };

  try {
    run();
  } finally {
    commandsObject.registerCommand = originalRegisterCommand;
  }

  assert.strictEqual(callbacks.length, expectedCount);
  return callbacks;
}
