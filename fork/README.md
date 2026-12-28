# Local fork releases

This directory belongs to the integration branch. Keep upstream feature branches free of packaging changes.

## Source and build environment

The fork sync workflow proposes a stable upstream release. Review its diff and any conflicts, merge it into integration and check the resulting commit before building. A branch update never grants permission to sign new code.

The build machine uses an ignored `.local/mderk/env.zsh` for `FORK_DISPLAY_NAME` (the installed app name), `ANDROID_HOME`, `JAVA_HOME` and PATH. Its pinned Node, pnpm and Bun tools live under `.local/mderk/toolchain`. Use a display name matching `Orca [A-Za-z0-9-]+`. The Intel Mac build requires Xcode, GitHub CLI access to upstream assets and Python 3 at `/usr/local/bin/python3`. Android uses JDK 17 and Android SDK build tools 36.0.0.

## Mac

From the repository root run `zsh fork/mac/stage.zsh integration`. The stage command accepts an exact reviewed revision reachable from integration. It requires the installed fork and its matching Apple Development identity. The build reuses verified upstream components only when their sources match. It keeps the release signing step separate from the temporary checkout.

The local channel checks the prepared offer on launch and every minute when automatic checks are enabled. The regular check for updates reads it immediately. Only an explicit install request initiates a restart. No code is fetched by the installed updater. The first update from a build without this channel needs the local installer once. A changed daemon protocol, signing identity, architecture or application ID blocks installation. The previous application remains in the release cache for recovery. The installer does not back up or migrate the profile.

## Android

Run `source .local/mderk/env.zsh` and initialize the signing key once with `/usr/local/bin/python3 -I fork/android/sign.py --init`. Back up the encrypted keystore in the local Library application support directory and its login Keychain password separately. Losing the signing identity prevents in-place updates.

Run `zsh fork/android/build.zsh integration 51` with a fresh, increasing version code for each release. The signed standalone APK lands under `~/.cache/orca-fork/android/`. Gradle only handles an intermediate package. The signing key stays outside the checkout. The release includes arm64 and x86_64. This is a local distribution channel. Install the signed file with Android's package installer and approve updates on the device. The official Play app can coexist with the fork. A debug installation of the same fork package has a different signer. Preserve its data before replacing it.

Verify launch without Metro, reconnect to a test host, then try quotation, dictation and submission with and without a prompt in a terminal and a structured chat. A configured speech provider on the paired Orca runtime handles server dictation. No microphone sample or credentials belong in the repository.
