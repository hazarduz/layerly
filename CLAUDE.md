# Notes for Claude

## Shipping changes
- The default branch is `claude/magical-rubin-2ab9cr`.
- When a change is finished and tested, merge it into the default branch and push it without asking.
  Pushing triggers `.github/workflows/docker.yml`, which builds and publishes the Docker image.
- Keep the README feature list up to date with user-facing changes.
- Every shipped user-facing change needs a version bump and CHANGELOG entry, or the in-app updater
  won't offer it: `node scripts/bump-version.js X.Y.Z "What changed"`. Write the notes for the people
  using Layerly (they appear in the "A new Layerly is here" window). Bump the patch number for fixes
  and small changes, the minor number for new features.
