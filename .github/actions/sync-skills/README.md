# sync-skills

Keeps a repo's committed agent skills in line with the categories it subscribes to. Skills go to `.agents/skills`, with symlinks in `.claude/skills` and real copies in `.cursor/skills`, so anyone (or any cloud agent) that clones the repo has them.

## Setup

`.github/skills.yml`:

```yaml
source: sanity-labs/engineering-skills@main   # a branch, tag or full commit SHA
categories: [rnd-eng]                         # from the source's .claude-plugin/marketplace.json
skills: [mcp-file-uploads]                    # optional single skills
exclude: []                                   # optional
```

`.github/workflows/sync-skills.yml`:

```yaml
name: Sync skills
on:
  schedule: [{ cron: '0 6 * * 1' }]
  workflow_dispatch:
permissions:
  contents: write
  pull-requests: write
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: sanity-labs/engineering-skills/.github/actions/sync-skills@main
```

The default `GITHUB_TOKEN` can only open the pull request if the repo allows it (Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests"). Otherwise pass a GitHub App token as `token`. Pull requests opened with `GITHUB_TOKEN` don't trigger other workflows.

## What it does

1. Resolves `source` to a commit and reads the categories from that commit's `marketplace.json`.
2. Installs the subscribed skills with the [skills CLI](https://github.com/vercel-labs/skills), pinned to that commit, and records them in `skills-lock.json`.
3. Removes skills from this source that are no longer subscribed, or no longer exist upstream. Renames from the source's `renames.json` are reported as renames.
4. Leaves skills from other sources in `skills-lock.json` alone. If one of them has the same name as a subscribed skill, it is skipped and listed in the PR.
5. Opens or updates one pull request on the `skills/sync` branch. The body lists added, updated, renamed and removed skills, plus lines in `AGENTS.md`, `CLAUDE.md` and similar files that still mention a renamed or removed skill.
