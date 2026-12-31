# Local fork releases

This directory belongs to the integration branch. Keep upstream feature branches free of packaging changes.

## Source and build environment

The fork sync workflow proposes a stable upstream release. Review its diff and any conflicts, merge it into integration and check the resulting commit before building. A branch update never grants permission to sign new code.

GitHub checks at minute 17 of each hour. A scheduled run can be delayed. For a missed release, dispatch `fork-sync.yml` on `integration` with `preview=false`. The workflow keeps one open update PR and preserves the fork's workflow directory.

### Preparing an update locally

The local Codex schedule is separate from GitHub Actions. It needs the Mac and access to this checkout. Work on the fork's proposal in an isolated worktree. Leave the user's working tree and feature branches alone.

1. Verify the PR owner, target, original proposal tree and both upstream release parents. Compare the release tags against the upstream repository. Stop if a tag moved or the proposal contains unrelated changes.
2. Use the previous release as the explicit merge base. The two releases may have other common ancestors. Preserve the exact workflow tree from integration. Review changes to build scripts and dependencies before running them.
3. Check mobile selection, dictation preferences, terminal submission, session isolation and installer compatibility as applicable. Run the repository's changed checks against the proposal before pushing a resolution. Recheck both PR refs and required checks before merging. Never force-push.
4. Record the reviewed commit, verification results and any blockers locally. Prepare unsigned inputs where possible. Wait for signing approval before running the signing or staging commands below. Keep installation, service restarts and APK delivery separate from preparation.

The build machine uses an ignored `.local/mderk/env.zsh` for `FORK_DISPLAY_NAME` (the installed app name), `ANDROID_HOME`, `JAVA_HOME` and PATH. Its pinned Node, pnpm and Bun tools live under `.local/mderk/toolchain`. Use a display name matching `Orca [A-Za-z0-9-]+`. The Intel Mac build requires Xcode, GitHub CLI access to upstream assets and Python 3 at `/usr/local/bin/python3`. Android uses JDK 17 and Android SDK build tools 36.0.0.

## Mac

From the repository root run `zsh fork/mac/stage.zsh integration`. The stage command accepts an exact reviewed revision reachable from integration. It requires the installed fork and its matching Apple Development identity. The build reuses verified upstream components only when their sources match. It keeps the release signing step separate from the temporary checkout.

The local channel checks the prepared offer on launch and every minute when automatic checks are enabled. The regular check for updates reads it immediately. Only an explicit install request initiates a restart. No code is fetched by the installed updater. The first update from a build without this channel needs the local installer once. A changed daemon protocol, signing identity, architecture or application ID blocks installation.

The running build supplies the installer. It selects the daemon PID file for the installed protocol (75 or 77). The 1.4.328 to 1.4.329 transition changes the daemon protocol and needs a separately reviewed upgrade. The normal channel rejects that transition. Builds containing the cleanup step remove their own previous bundle after checking the new process, the profile, both daemon PIDs and every original terminal's PTY and incarnation ID. An incomplete list or a missing session leaves the previous bundle in the cache. The installer does not back up or migrate the profile.

## Linux user service

This tool targets an existing standalone Node installation of `orca-server.service` with a dedicated user, a fixed private bind address, `KillMode=process` and an existing `~/.orca` profile. Managed SSH deployments use a different updater.

1. Build the checker with `zsh fork/linux/build.zsh` in the same reviewed checkout as the new server. Run the resulting `.local/mderk/orca-upgrade.cjs` with Node 24 as the service user. Start with `node orca-upgrade.cjs --check`. It reads the live profile locally and tests how this revision would load and reserialize active credentials. Only counts are printed.
2. Independently verify the new Linux server archive and unpack it to a fresh version directory under `~/.local/opt`. Preserve the sibling `orcad/` and `runtimes/` directories. The checker verifies the bundled Node binary against `orcad/.runtime-node`. It does not authenticate the distribution. Keep the existing server directory intact. Review `node orca-upgrade.cjs --plan /absolute/path/to/orcad/orcad.js` before scheduling a restart.
3. During an approved maintenance window, run the same command with `--apply`. It writes a user service override, pins `ORCA_USER_DATA=%h/.orca`, keeps the existing network options and starts the server with its bundled Node so systemd tracks the runtime PID directly. It checks the host identity, device credentials, daemon PIDs and terminal IDs again. The override stays in place if verification fails. Inspect the service and journal before taking further action. Never restore revoked credentials from an older registry. A migrated registry can contain hashes an old server cannot read.
4. Confirm reconnection from previously paired clients. The checks cannot prove device-side credentials still exist. Installing a second Android package starts with its own empty client storage.

## Android

Run `source .local/mderk/env.zsh` and initialize the signing key once with `/usr/local/bin/python3 -I fork/android/sign.py --init`. Back up the encrypted keystore in the local Library application support directory and its login Keychain password separately. Losing the signing identity prevents in-place updates.

Run `zsh fork/android/build.zsh integration 51` with a fresh, increasing version code for each release. The signed standalone APK lands under `~/.cache/orca-fork/android/`. Gradle only handles an intermediate package. The signing key stays outside the checkout. The release includes arm64 and x86_64. This is a local distribution channel. Install the signed file with Android's package installer and approve updates on the device. The official Play app can coexist with the fork. A debug installation of the same fork package has a different signer. Preserve its data before replacing it.

Verify launch without Metro, reconnect to a test host, then try quotation, dictation and submission with and without a prompt in a terminal and a structured chat. A configured speech provider on the paired Orca runtime handles server dictation. No microphone sample or credentials belong in the repository.
