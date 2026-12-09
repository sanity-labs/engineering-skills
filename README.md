# Sanity engineering skills

[![skills.sh](https://skills.sh/b/sanity-labs/engineering-skills)](https://skills.sh/sanity-labs/engineering-skills)

Agent skills from the [Sanity engineering blog](https://www.sanity.io/engineering). When a post teaches something you could apply to your own work, we package the lessons as a skill so your agent can use them too. Each skill links back to the post it came from.

## Skills

| Skill | What it's for | From the post |
|---|---|---|
| [`mcp-file-uploads`](skills/mcp-file-uploads/SKILL.md) | Building file uploads for an MCP server without routing bytes through the model, ready for the draft MCP files extension | [What half a million agent uploads taught us about files in MCP](https://www.sanity.io/engineering/what-half-a-million-agent-uploads-taught-us-about-files-in-mcp) |

## From Sanity's internal skills

Some of the skills we use inside Sanity are useful to anyone building on Sanity. The ones listed here are copied from our internal skills repo and kept in sync. Each one is opted in by its owner and checked for internal links and IDs before it's published. Don't edit them here; changes come from the source.

| Skill | What it's for |
|---|---|
| [`sanity-ui-patterns`](skills/sanity-ui-patterns/SKILL.md) | Building Studio tools, plugins, custom inputs and App SDK apps with Sanity UI |
| [`editor-experience-best-practices`](skills/editor-experience-best-practices/SKILL.md) | Field titles, descriptions, validation, grouping and previews that work for content editors |
| [`portable-text-editor`](skills/portable-text-editor/SKILL.md) | Building and debugging editors with `@portabletext/editor` |
| [`product-copy`](skills/product-copy/SKILL.md) | Writing and reviewing UI text, error messages and CLI output for Sanity products |

## Categories

Skills are grouped in [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json): `blog` for skills from the engineering blog, `rnd-eng` for the ones above.

To keep a repo subscribed to a category, add `.github/skills.yml`:

```yaml
source: sanity-labs/engineering-skills@main
categories: [rnd-eng]
skills: [mcp-file-uploads]   # optional extras
exclude: []                  # optional
```

and a workflow that runs the [sync action](.github/actions/sync-skills/README.md). It opens a pull request when skills are added, updated, renamed or removed.

## Install

With the [skills CLI](https://skills.sh):

```sh
npx skills add sanity-labs/engineering-skills --skill mcp-file-uploads
```

Or copy a skill's folder into your agent's skills directory.

## Adding a skill

1. Put it in `skills/<name>/SKILL.md`, with `name` and `description` frontmatter and any supporting files beside it.
2. Link the engineering blog post it comes from, and add a row to the table above.
3. Have the post's author review it before it merges.

These are experiments from Sanity Labs. They're not covered by Sanity support. Issues and pull requests are welcome.

## License

[MIT](LICENSE)
