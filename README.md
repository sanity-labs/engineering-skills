# Sanity engineering skills

[![skills.sh](https://skills.sh/b/sanity-labs/engineering-skills)](https://skills.sh/sanity-labs/engineering-skills)

Agent skills from the [Sanity engineering blog](https://www.sanity.io/engineering). When a post teaches something you could apply to your own work, we package the lessons as a skill so your agent can use them too. Each skill links back to the post it came from.

## Skills

| Skill | What it's for | From the post |
|---|---|---|
| [`mcp-file-uploads`](skills/mcp-file-uploads/SKILL.md) | Building file uploads for an MCP server without routing bytes through the model, ready for the draft MCP files extension | [What half a million agent uploads taught us about files in MCP](https://www.sanity.io/engineering/what-half-a-million-agent-uploads-taught-us-about-files-in-mcp) |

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
