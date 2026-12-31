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

Keep upstream sync changes on `mderk/upstream-sync/*` branches and merge those into `integration` separately. After merging an upstream release, update each active feature only from clean upstream history. If upstream adopts a feature, check the combined result before dropping local changes.

## Stable releases

The workflow checks for a stable Orca release at minute 17 of each hour when enabled. It opens a pull request into `integration`, even when GitHub needs conflicts resolved. The candidate contains the new release with `.github/workflows` copied from the fork. Its parents are the previously installed upstream tag and the new upstream tag. The old tag must be an ancestor of `integration`. This lets Git compare the two releases while preserving changes made on the fork.

The candidate is a release snapshot. Never install it directly. Review the three-way result with `integration` and use a merge commit to retain upstream ancestry. Review upstream workflow changes separately when adopting them.

## Enable the schedule

GitHub runs schedules from the repository's default branch. The workflow must exist on that branch. If `main` remains a clean mirror, choose `integration` as the default in the fork settings to enable scheduling. [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

Enable **Fork upstream sync** in Actions. Keep upstream deployment and publishing workflows disabled on the fork. In **Settings → Actions → General**, allow GitHub Actions to create pull requests. The job requests repository contents and pull requests write permissions for the built-in token. It uses GitHub API calls and runs without a repository checkout. [GitHub Actions repository settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)

Run **Fork upstream sync → Run workflow** with preview checked. Once preview reports the expected release and target branch, a normal run can open a pull request. Approve its workflow runs in the pull request when GitHub prompts. Review the diff and checks before merging. Use a merge commit so the integration branch retains the upstream release commit in its history. [GitHub token behavior](https://docs.github.com/en/actions/concepts/security/github_token)

## Resolve a conflict or a refused merge

For a conflicting PR, fetch the proposal branch named by the PR, switch to that branch in a clean worktree and merge `origin/integration` into it. Resolve conflicts there. Verify the resulting tree against the release tag and run the fork checks before pushing the resolution. Never force-push a proposal.

If the job failed before creating a PR, inspect its summary. Verify the release tag, fork permissions and previous tag ancestry. A rerun accepts an existing candidate only when its tree and both parents match. If someone has already resolved it by hand, review that branch directly. Older proposals stay open until reviewed.

## Build and update the apps

The source update workflow ends at the pull request. A separate release workflow can build and publish tested Mac and Android artifacts from the integration branch, with the fork's signing and update configuration. A Git merge on its own does not update an installed app.
