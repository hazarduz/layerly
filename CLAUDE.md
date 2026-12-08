# Notes for Claude

## Shipping changes
- The default branch is `claude/magical-rubin-2ab9cr`.
- When a change is finished and tested, merge it into the default branch and push it without asking.
  Pushing triggers `.github/workflows/docker.yml`, which builds and publishes the Docker image.
- Keep the README feature list up to date with user-facing changes.
