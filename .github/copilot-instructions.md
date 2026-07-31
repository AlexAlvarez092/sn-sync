# sn-sync — Copilot Instructions

## Development workflow

Follow this workflow for every implementation, no matter how small.

### 1. Start with an issue

Before writing any code, create a GitHub issue that documents:
- What problem is being solved and why
- What the proposed change is
- Acceptance criteria

Use the issue templates in `.github/ISSUE_TEMPLATE/`. Reference the issue number in all subsequent branch names, commits, and the PR.

### 2. Create a branch

```bash
git checkout -b feat/<issue-number>-<short-slug>   # new feature
git checkout -b fix/<issue-number>-<short-slug>    # bug fix
git checkout -b refactor/<issue-number>-<short-slug>
```

Never work directly on `master`.

### 3. Review before every commit

Before running `git commit`, review the full diff:
- No dead imports, dead variables, or dead fields
- No inline hardcoded strings (use constants)
- No leftover debug code
- Types are as narrow as they need to be — not wider
- Every parameter passed to a function is actually read by the receiver
- **Documentation updated** — if the commit changes command logic, a corresponding update to `developer-docs/sn-<command>.md` must be in the same commit. If it changes user-visible behavior, `docs/` must be updated too. Never commit code changes without the matching doc changes.

### 4. Final quality gate before opening a PR

Before opening a pull request, verify all of the following:

1. `npm run compile` — zero errors
2. `npm test` — all tests pass
3. `npm run coverage` — 100% coverage (statements, branches, functions, lines)
4. All documentation updated:
   - User behavior changes → `docs/`
   - Command logic changes → `developer-docs/sn-<command>.md`
   - Architecture changes → `developer-docs/architecture.md`
5. Full code review: logic, dead code, type contracts, test quality, doc accuracy
6. Update these Copilot instructions with any lessons learned from the implementation

### 5. Open a PR using the template

Use `.github/pull_request_template.md`. Fill in every section. Reference `Closes #<issue>`.

### 6. Update this file after every implementation

At the end of each implementation, add any new lessons learned to the **Lessons learned** section at the bottom of this file. This keeps Copilot's context accurate for future sessions.

---

## Language

**English is the primary language of this project.** All of the following must be written in English:

- Code (identifiers, comments, docstrings)
- Commit messages
- Issue titles and bodies
- Pull request titles and bodies
- Documentation (`docs/`, `developer-docs/`, `AGENTS.md`)
- GitHub comments and review notes

---

## What this project is

sn-sync is a **VS Code extension** that syncs ServiceNow script records (server-side scripts, client scripts, etc.) to local files. It allows developers to edit ServiceNow code locally and push/pull changes bidirectionally. The extension authenticates via Basic auth or OAuth, tracks a local sync index for conflict detection, and surfaces all operations through VS Code commands and a status bar.

## Tech stack

- **TypeScript** with `"module": "Node16"` and `"strict": true`
- **VS Code Extension API** (`@types/vscode` v1.120+)
- **Mocha** via `@vscode/test-cli` and `@vscode/test-electron` — tests run inside a real VS Code instance
- **got** for HTTP calls to the ServiceNow REST API
- **tsc-alias** to resolve path aliases in compiled output
- **ESLint** with `typescript-eslint`

## Module system — critical

The project uses **Node16 module resolution**. This means:

- All imports **must use `.js` extensions** even when importing `.ts` files: `import { foo } from "./foo.js"`
- **Do not install ESM-only packages** — they will fail at runtime with Node16/CJS. Check `"type"` in a package's `package.json` before adding it.
- CJS interop shims (`.cts` files) are sometimes needed for packages with ESM-only type exports.

## Path aliases

| Alias | Resolves to |
|-------|------------|
| `@shared/*` | `src/shared/*` |
| `@commands/*` | `src/commands/*` |
| `@services/*` | `src/services/*` |
| `@test/*` | `src/test/*` |
| `@/*` | `src/*` |

Always use aliases in imports, never relative `../../` paths across directory boundaries.

## Architecture

### Command pattern (runtime injection)

Every command follows this pattern for testability:

```typescript
// 1. Define a Runtime interface extending SnBaseCommandRuntime
export interface SnFooRuntime extends SnBaseCommandRuntime {
  getSomething(): Something | undefined;
}

// 2. Declare a defaultRuntime wiring real VS Code APIs
const defaultRuntime: SnFooRuntime = {
  ...defaultBaseRuntime,
  getSomething: () => vscode.window.something,
};

// 3. Command function accepts runtime as optional last parameter
export async function runSnFooCommand(
  context: vscode.ExtensionContext,
  someService: SomeServiceApi,
  runtime: SnFooRuntime = defaultRuntime,
): Promise<void> { ... }

// 4. Register in extension.ts using registerCommandWithStatus
export function registerSnFooCommand(context: vscode.ExtensionContext): void {
  registerCommandWithStatus({
    context,
    commandId: SN_SYNC_COMMANDS.FOO,
    task: () => runSnFooCommand(context, new SomeService()),
    message: "sn-sync: doing foo...",
  });
}
```

`SnBaseCommandRuntime` provides: `getWorkspaceFolderUri()`, `showErrorMessage()`, `showInformationMessage()`.

### Index service

`SnSyncIndexService` is the source of truth for sync state. It persists entries in `vscode.workspaceState`. Each entry tracks:

```typescript
{ localPath, table, sysId, fieldName, baseHash, updatedAt }
```

- `baseHash` is a SHA256 of the last known clean content (after pull or successful push)
- Push commands compare `hash(localContent)` vs `entry.baseHash` to detect local changes
- Push commands compare `hash(remoteContent)` vs `entry.baseHash` to detect remote conflicts

### Conflict resolution

When `remoteHash !== entry.baseHash`, the push command calls `runtime.resolveConflict()`. The resolver presents a quick pick with two options:

- **Overwrite remote** — push local content as-is
- **Discard local** — write remote content to disk and update baseline (no push)

If the picker is dismissed or the discard confirmation is declined, the result is `skip` (internal only, not shown to users).

### Error handling

All command errors are normalized through `showPrefixedCommandError(runtime, PREFIX, error)`. This:
1. Categorizes the error (auth / network / conflict / validation / unknown)
2. Redacts sensitive values (tokens, passwords, JWTs) from context
3. Shows a user message: `<PREFIX> (<ERROR_CODE>) <details>`
4. Logs a full diagnostic to the `sn-sync diagnostics` output channel

### Constants

All user-facing strings live in `src/shared/constants/snSyncConstants.ts` (barrel). Never hardcode UI strings inline — always add to `SN_SYNC_MESSAGES`, `SN_SYNC_PUSH_CONFLICT_UI`, etc.

## Test conventions

Tests run inside a real VS Code process. There is no Jest — only Mocha `suite`/`test`.

### Service mocks

Mock services as plain objects satisfying the `*Api` interface:

```typescript
const pushService = {
  getRemoteFieldContent: async () => "remote",
  pushFieldContent: async () => "stored",
} satisfies Partial<SnPushServiceApi> as SnPushServiceApi;
```

### Runtime mocks

```typescript
const runtime: SnFooRuntime = {
  getWorkspaceFolderUri: () => vscode.Uri.file(tempDir),
  showErrorMessage: async (msg) => { errors.push(msg); return undefined; },
  showInformationMessage: async (msg) => { infos.push(msg); return undefined; },
  getSomething: () => mockValue,
};
```

### Filesystem

Use real temp directories when the command writes to disk:

```typescript
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sn-sync-foo-"));
try {
  // ... test body
} finally {
  await fs.rm(tempDir, { recursive: true, force: true });
}
```

### Patching VS Code APIs

Use `Object.defineProperty` to patch read-only VS Code properties:

```typescript
function withPatchedWorkspaceFolders(folders, run) {
  const orig = Object.getOwnPropertyDescriptor(vscode.workspace, "workspaceFolders");
  Object.defineProperty(vscode.workspace, "workspaceFolders", { configurable: true, value: folders });
  try { return run(); } finally { Object.defineProperty(vscode.workspace, "workspaceFolders", orig); }
}
```

For `vscode.window.*` methods (showQuickPick, showWarningMessage), cast through `unknown`:

```typescript
const w = vscode.window as unknown as { showQuickPick: typeof vscode.window.showQuickPick };
const orig = w.showQuickPick;
w.showQuickPick = myMock as unknown as typeof vscode.window.showQuickPick;
try { await run(); } finally { w.showQuickPick = orig; }
```

### Assertions

- Capture messages/calls in arrays inside the mock, then assert on the captured values
- Use `assert.deepStrictEqual` for exact matches, `assert.ok(arr.some(...))` for partial checks
- Always assert on **disk state** (read the file with `fs.readFile`) when the command writes to disk — mock writes are not enough

## What NOT to do

- **Do not use `_open.*`** — any VS Code API prefixed with `_` is private and unreliable
- **Do not install ESM-only packages** — they break Node16/CJS builds
- **Do not hardcode UI strings** — add them to the constants files
- **Do not use `as` casts without `unknown` in between** when the types don't overlap
- **Do not write to disk inside mocks** — keep mocks pure; use real temp dirs for disk operations
- **Do not add `merged` field to `SnPushConflictStats`** — merge was removed intentionally; see issue #87
- **Do not reference `SnBaseSnapshotStore` or `diff3`** — both were removed; see issues #87, #89

## Running the project

```bash
npm run compile     # clean + tsc + tsc-alias
npm run lint        # eslint src/
npm test            # compile + lint + vscode-test (449 tests)
npm run coverage    # compile + lint + vscode-test --coverage
```

---

## Lessons learned

This section is updated after each implementation. It captures mistakes, surprises, and decisions that future sessions should know about.

### Interface fields must match what the implementation actually reads

When refactoring, always check that every field declared in an interface is actually read by the function that receives it. In the merge removal (PR #90), `SnPushConflictResolverInput` kept `workspaceFolderUri` and `remoteContent` after the merge path was deleted — the resolver only used `candidate.localPath`. Similarly, `SnPushConflictCandidate.localContent` was kept after merge was removed, even though the resolver never reads content. Unused fields were caught only in review, not during the initial implementation. **Before committing: grep every field of every modified interface and confirm it is read.**

### Test helpers must not do I/O for unused values

The `withPatchedConflictUi` test helper created a real temp directory solely to produce a `workspaceFolderUri` that the function under test never read. Always ask: does the function under test actually use this value? If not, use a stub (`vscode.Uri.file("/fake")`).

### `_open.mergeEditor` is private and unusable

The VS Code `_open.mergeEditor` command is prefixed with `_` (private). With an empty base it auto-resolves to local content and shows "0 Conflicts Remaining" regardless of configuration. It cannot be used for conflict resolution. Do not attempt to use any `_`-prefixed VS Code command or API.

### node-diff3 is ESM-only and incompatible with Node16/CJS

`node-diff3` v3.2.1 exports ESM-only types. Static `import` from a CJS context (`.ts` file with `"module": "Node16"`) fails with TS1479. A `.cts` shim with `require()` is a workaround, but adds complexity. Before installing any npm package, verify it is CJS-compatible by checking its `"type"` field and `"exports"` map in `package.json`.

### Conflict marker UX is not acceptable

Writing raw diff3 conflict markers (`<<<<<<< local`, `=======`, `>>>>>>> remote`) to a file and asking the user to edit them manually is not acceptable UX for a VS Code extension. The merge option was removed entirely in PR #90. If a merge/3-way diff UX is needed in the future, it must use a proper editor integration — not raw conflict markers written to the working file.

### Review in layers, not all at once

Doing a single review pass at the end misses issues introduced mid-implementation. After each logical change (e.g. removing a feature, adding a service, rewriting a test helper), do a focused review of just that change before moving on. Defer broad review to the end only for catching interactions between changes.

### Always update both docs/ and developer-docs/ before opening a PR

Any implementation that changes user-visible behavior must update `docs/` **and** any implementation that changes command logic must update `developer-docs/sn-<command>.md`. Both must be done in the same commit as the code change, before opening the PR — not as follow-up corrections after the fact.

### Track documentation as an explicit todo, never as an afterthought

Documentation has been forgotten twice (PRs #90, #95). The root cause: it was never tracked as a todo item during planning. **Every time implementation todos are created, a documentation todo must be created alongside them.** The doc todo must be marked done before the first `git commit` that touches command logic. If the SQL todos list does not contain a doc item, the planning is incomplete — stop and add it before writing any code.

### Watch for aliased objects used for bookkeeping vs. mutation

In the rename-cleanup fix (issue #97), `SnSyncIndexService.recordPullFiles` originally passed `state.entries` itself as the "lookup" map used to detect renamed source entries, deleting matched keys from it purely for bookkeeping (to avoid reprocessing the same old entry twice). Because `lookupEntries` was the *same object reference* as `state.entries`, that bookkeeping deletion accidentally deleted the entry from `state` too — even in the "conflict, must keep the old entry" branch. **When a map is used only for internal bookkeeping (dedup/visited-tracking) alongside a map that holds real persisted state, always pass a separate copy (`{ ...state.entries }`) — never reuse the same reference for both purposes.** This bug was only caught while writing the conflict-preservation test, not during initial implementation or manual review.

### vscode-test Electron download failures in this environment

`npm test` / `npm run coverage` invoke `@vscode/test-electron`, which downloads a large (~264MB) VS Code build via Node's HTTPS client. This has repeatedly failed with `ECONNRESET`/`Error: aborted` in this sandbox, even though `curl -sSL` can fetch the same URL reliably in seconds. Workaround: download the zip manually with `curl -sSL <url> -o /tmp/vscode_test.zip`, extract with `ditto -x -k /tmp/vscode_test.zip .vscode-test/vscode-darwin-arm64-<version>/`, and create an empty `is-complete` marker file inside that directory (matching the convention of other cached versions already present). Repeat if the cache is cleared or the pinned VS Code version changes.

### `@vscode/test-electron` must stay current or fresh VS Code downloads break tests entirely

Newer stable VS Code builds (observed starting around 1.110+, confirmed broken on 1.131.0) renamed the macOS app's main executable from `Electron` to `Code` (`Contents/MacOS/Code`, matching `CFBundleExecutable` in `Info.plist`). `@vscode/test-electron` 2.5.2 hardcoded the old path (`Contents/MacOS/Electron`), so every fresh `.vscode-test` download failed with `spawn .../MacOS/Electron ENOENT` — this had nothing to do with corrupted downloads or network issues, and re-downloading or manually extracting with `ditto` did not help. Fixed by upgrading `@vscode/test-electron` (2.5.2 → 3.1.0, which resolves the executable dynamically) and `@vscode/test-cli` in the same change (issue #103). **Never assume a `spawn ... ENOENT` failure in the VS Code Electron test harness is a download/network problem before checking whether `Contents/MacOS/` actually contains the exact filename `@vscode/test-electron` expects — check `node_modules/@vscode/test-electron/out/util.js` if unsure.**

### Never modify or codesign VS Code app bundles on the user's real machine to "fix" a broken test download

While debugging the ENOENT above, copying a binary to a fake `Electron` filename and running `codesign` on the downloaded test VS Code app triggered real macOS Gatekeeper/`amfid` security prompts on the user's actual machine — this environment is not an isolated sandbox separate from the user, and actions on it are real. If a downloaded test artifact looks incomplete/broken, prefer re-downloading cleanly (`rm -rf .vscode-test/<version>` + retry, or `curl`+`ditto`) over patching/signing binaries, and always confirm with the user before running `codesign` or similar security-sensitive commands against any `.app` bundle.

### Coverage HTML can be parsed directly to find uncovered lines

When `npm run coverage` reports fractional coverage (e.g. 99.97%) but the console summary doesn't say which lines, the generated `coverage/**/*.ts.html` report can be parsed with a regex on `<span class="cline-any cline-(\w+)">` — the Nth match corresponds to the Nth source line, and `cline-no` marks uncovered lines. This is faster than guessing from branch logic alone.

### Threading a new boolean preference through multiple pull entry points

Issue #101 (`sn-sync.pull.skipEmptyFields`) required touching 4 pull commands, a shared scoped-pull helper (`snScopedPullCommandService.ts`), and the full preference-resolution chain (`config.ts` → `snSyncDefaults.ts` → `snSyncConfigService.ts` → `snPreferencesService.ts`). When adding a new preference, follow the exact shape of an existing sibling preference (here, `clearBeforePull`) end-to-end rather than guessing which files need it — grep for the sibling field name across `src/` first to get the full list of touch points. Also note: changing `writeRecordFiles`'s return value from a fixed "intended field count" to an actual "written file count" was a deliberate, backward-compatible semantics change (skipped fields no longer count towards `SnPullSummary.files`) — confirm downstream consumers only rely on record-level success flags, not the exact file count, before making such a change.

### Beware of "normalize by silently dropping" as a config validation pattern

Issue #99: `SnSyncConfigService` had `normalizeSyncSetting`, which silently dropped any `.snsyncrc` `settings` entry that failed validation (missing `folder`/`table`/`key`, no `fields`, or duplicate `fields[].extension`). Worse, `initialize()` — called at the top of nearly every config method, including every pull command — read the config through this same silent-drop path and then **wrote the result back to disk**, permanently deleting the user's invalid-but-intentional entries from `.snsyncrc` without any warning. The fix: (1) `initialize()`'s legacy-auth-field sanitization must read/write `settings` as raw, untouched data — never through a validating/normalizing path; (2) validation must happen at a separate step (`getSyncSettings`) that reports *all* issues (folder/table + specific reason + a suggested fix) via a thrown error (`SnSyncConfigValidationError`), never a per-entry silent filter. **Rule of thumb: any code path that both (a) reads+validates user-editable config and (b) writes that config back to disk is a data-loss risk — the write path must never depend on the validating/filtering path's output.**

### Testing every branch of multi-condition validation logic requires one fixture per branch

When a validator has several sequential guard clauses (missing field A → issue, missing field B → issue, invalid shape C → issue, …), 100% branch coverage requires a distinct raw fixture that satisfies all *earlier* guards but fails exactly *this* one — a single "kitchen sink" invalid object will only ever hit the first failing guard. Build the fixture list guard-by-guard (one raw entry per branch) rather than trying to cram multiple failure modes into one object.

### A shared global lock must account for reentrant/nested command invocations, not just parallel ones

Issue #107 (found by manual testing after #100/#102 shipped): the process-wide execution lock in `registerCommandWithStatus` blocked ALL sn-sync commands from running concurrently, including a command invoking another sn-sync command as part of its own execution. `sn: pull`/`sn: push` are scope-dispatcher commands that show a quick pick and then call `vscode.commands.executeCommand(concreteCommandId)` while still holding the lock — the concrete command is also registered via `registerCommandWithStatus`, so it saw the lock already held by its own outer dispatcher and was falsely blocked with "another command is already running", even with nothing else running. This exact reentrancy concern had been raised speculatively during #100's implementation (per that PR's own notes) but was never tested with a real nested `executeCommand` call — only synthetic/mocked scenarios were verified, so the bug shipped and required a follow-up issue and manual reproduction (via screenshot) to catch. **Lesson: when adding any global/shared lock or singleton state that gates command execution, explicitly test the reentrant case (a locked resource being accessed again from within the same logical operation) using the real dispatch mechanism (real `vscode.commands.registerCommand`/`executeCommand`, not a captured callback), not just the "two independent callers" case.** The fix used `AsyncLocalStorage<true>` to mark "already inside this lock" for the current async call chain, so nested invocations bypass the warning/re-acquisition while genuinely independent invocations are still blocked. A regression test using the real `vscode.commands` dispatch (not the `withCapturedRegisterCommand` mock helper) was necessary to empirically confirm `AsyncLocalStorage` context actually propagates through VS Code's real command-execution layer — this could not be assumed from the mocked test helpers alone.

### Fake runtimes that ignore their own inputs are a coverage-invisible blind spot (#111)

A background audit of the test suite (triggered by discussing the #107 bug with the user) found three concrete patterns where 100% line/branch coverage still hid real regressions, because a mock replaced the exact interaction a test claimed to verify:

1. **`snPullCommand.test.ts` / `snPushCommand.test.ts` dispatch tests** only asserted that the right command *string* was passed to a mocked `executeCommand` — they never verified that string is genuinely wired up by production activation, so a typo in `SN_SYNC_COMMANDS` or a missing registration in `extension.ts` would pass unnoticed.
2. **`snCommandRuntime.test.ts` lock tests** (3 of 4) used a `withCapturedRegisterCommand` helper that patched `registerCommand` to capture the callback and invoke it directly — bypassing VS Code's real command-dispatch RPC layer entirely, the exact layer the `AsyncLocalStorage` fix from #107 depends on. Converted all three to register real commands and drive them via real `vscode.commands.executeCommand`, and deleted the now-unused capture helper.
3. **`snStatusBarService.test.ts`'s `FakeStatusBarRuntime.showQuickPick()`** ignored the real `items` array the service built and always returned a pre-set fake object — so a bug in the real item-building logic (wrong label, wrong filtering, duplicate entries) could never fail this test. Fixed by having the fake record the real `items` it was given and resolve the "byLabel" selection *from that real array*, only falling back to a raw override for the one legitimate edge case that must stay outside the real list (an unmapped/stale label).

**Lesson: a fake/mock that ignores the real arguments passed to it (and returns a fixed canned value instead) can make a test pass regardless of whether the code under test built those arguments correctly.** When writing a fake for a `Runtime` interface method whose *real* job is to be driven by data computed elsewhere in the same command (like quick-pick items, or a dispatched command ID), prefer deriving the fake's return value from the real input it received over hardcoding an unrelated canned result. Reserve raw/canned overrides only for deliberately out-of-band edge cases, and comment why.

### Registering a real production command ID in a test races with the extension's own activation timing (found fixing #111)

The first attempt at fixing blind spot #1 above (`snPullCommand.test.ts` / `snPushCommand.test.ts`) called the real `vscode.commands.registerCommand(SN_SYNC_COMMANDS.PULL_BY_SYS_ID, ...)` directly in a test, mirroring the #107 nested-lock pattern. This passed reliably in local runs but failed intermittently in CI with `Error: command 'sn-sync.pull-by-sys-id' already exists`. Root cause: sn-sync's `activationEvents` is `["workspaceContains:.snsyncrc"]` — the extension only activates for real (running `extension.ts`'s `activate()`, which registers every production command permanently) when some *earlier* test in the suite happens to open a temp workspace containing a real `.snsyncrc` file. Whether and exactly when that has happened by the time a given test file runs is non-deterministic across machines/CI, so a test that unconditionally calls `registerCommand` on an already-production-owned ID will collide as soon as activation has already fired earlier in that particular run — and VS Code's `registerCommand` API has no way to "replace" or inspect an existing registration; the second call always throws. A static check against `package.json`'s `contributes.commands` was also tried and rejected: several internal-only dispatch targets (e.g. `sn-sync.push-modified`, `sn-sync.push-report`) are intentionally *not* declared there (only their own dispatcher, `sn-sync.push`, is), so the check couldn't pass for all commands.

The working fix: add a dedicated `src/test/unit/extension.test.ts` that imports and calls the real `activate()` function *directly*, with `vscode.commands.registerCommand` patched to a recording fake (not the live registry), asserting every `SN_SYNC_COMMANDS.*` id appears among the ids `activate()` tried to register. This proves the same thing (a `SN_SYNC_COMMANDS` constant is genuinely wired to a real registration call in production code) with zero dependency on whether the test host's own real activation has fired yet, and zero risk of colliding with it. The same file also calls `deactivate()` directly — previously, `extension.ts`'s `deactivate()` (and sometimes `activate()`) only reached 100% coverage by incidentally being triggered through the test host's real (flaky-timed) activation/shutdown lifecycle; calling both directly in a unit test makes that coverage deterministic instead of luck-dependent.

**Lesson: never call `vscode.commands.registerCommand` on a real, already-shipped production command ID from a test, even transiently with try/finally disposal — if the extension's own activation has already claimed that ID elsewhere in the same test run (which is unpredictable when activation is workspace-content-gated), the call throws before your `finally` ever runs.** To verify "this command ID constant is really wired up by production code," call the registration entry point (`activate()`, or the specific `registerSn*Command` function) directly with a *patched/recording* `registerCommand`, never the real one.

### Command-ID collisions can leak from production activation into a single test file's own registration test (#112)

Found incidentally while implementing #111: `npm test` intermittently failed with `Error: command 'sn-sync.auth-validate' already exists`. Root cause: `extension.ts` registers this command for real during test-host activation (these are Mocha tests running inside a real, fully-activated VS Code extension host, not a bare Node process), and `snAuthValidateCommand.test.ts`'s first test called `registerSnAuthValidateCommand(context)` directly against the real `vscode.commands.registerCommand` instead of patching it first — the only command test file doing so, unlike every sibling. **Lesson: any test file for a `registerSn*Command` function's "registers command and stores disposable" test must patch `vscode.commands.registerCommand` before calling the real register function, exactly like all its sibling test files do — grep sibling test files for the pattern before writing a new command test file, don't assume the direct call is safe just because it's a test.**
