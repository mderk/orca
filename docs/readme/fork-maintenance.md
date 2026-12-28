# Maintaining the fork

Build and run the desktop and mobile apps from `integration`. Keep `main` available as an upstream mirror. The `mderk/quick-comments` branch carries the Quick Comments backport for the stable desktop release.

Start each `feature/*` branch from the current upstream PR base. Keep the application build settings, signing, plugin secrets and maintenance workflows out of feature commits. For example, `feature/quick-comments` targets `stablyai/orca:main`. Submit upstream PRs directly from the feature branch.

When a release and upstream main have diverged, cherry-pick only the feature changes onto a branch based on that release. Merge that backport into `integration` to avoid importing unreleased upstream changes. Otherwise merge the feature directly.

To integrate a feature after review, start with a clean checkout and use a merge commit. Resolve any conflicts with other features on `integration`. Never merge `integration` back into a feature.

```sh
git switch integration
git pull --ff-only origin integration
git merge --no-ff mderk/quick-comments
```

Keep upstream sync changes on `fork/upstream-sync` and merge those into `integration` separately. After merging an upstream release, update each active feature only from clean upstream history. If upstream adopts a feature, check the combined result before dropping local changes.

## Stable releases

The workflow checks for a stable Orca release daily at 06:17 UTC when enabled. It proposes a merge into `integration` through a pull request. Review the diff and run checks before merging.

## Enable the schedule

GitHub runs schedules from the repository's default branch. The workflow must exist on that branch. If `main` remains a clean mirror, choose `integration` as the default in the fork settings to enable scheduling. [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

Enable **Fork upstream sync** in Actions. Keep upstream deployment and publishing workflows disabled on the fork. In **Settings → Actions → General**, allow GitHub Actions to create pull requests. The job requests repository contents and pull requests write permissions for the built-in token. It uses GitHub API calls and runs without a repository checkout. [GitHub Actions repository settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)

Run **Fork upstream sync → Run workflow** with preview checked. Once preview reports the expected release and target branch, a normal run can open a pull request. Approve its workflow runs in the pull request when GitHub prompts. Review the diff and checks before merging. Use a merge commit so the integration branch retains the upstream release commit in its history. [GitHub token behavior](https://docs.github.com/en/actions/concepts/security/github_token)

## Resolve a conflict or a refused merge

Check the failed run's summary for the release tag. The integration branch stays at its current commit. GitHub may also refuse an update that changes workflow files when the built-in token lacks permission. Prepare the update in a fresh worktree or clean checkout using your usual repository credentials.

```sh
git fetch origin integration
git fetch upstream tag vX.Y.Z
git switch -c mderk/manual-sync/vX.Y.Z origin/integration
git merge --no-ff vX.Y.Z
```

Replace `vX.Y.Z` with the release tag from the summary. If a shallow checkout cannot find a common ancestor, deepen the upstream history and retry. If Git reports conflicts, resolve them and finish the merge. Run `pnpm check:changed` before pushing the manual update branch. Open a pull request against `integration`. Keep source, workflow and build changes in review before running CI with release credentials.

A prepared proposal branch can remain after a conflict or a failed pull request creation. Its name contains the input commits. A rerun verifies the branch instead of rewriting it. Remove stale proposal branches after reviewing them if they are no longer needed.

## Build and update the apps

The source update workflow ends at the pull request. A separate release workflow can build and publish tested Mac and Android artifacts from the integration branch, with the fork's signing and update configuration. A Git merge on its own does not update an installed app.
