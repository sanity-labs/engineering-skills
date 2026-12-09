---
name: mcp-file-uploads
description: Design and build file uploads (images, PDFs, attachments) for an MCP server so the bytes never pass through the model's context, and so the design moves cleanly onto the draft MCP files extension (io.modelcontextprotocol/files) as clients adopt it. Use when an MCP tool must accept or ingest files, when agents report they can't upload to your server, when base64 tool arguments are bloating context, or when planning support for the files extension. Not for general MCP tool design, and not for servers that only send files to clients.
---

# MCP file uploads

MCP has no stable way to move a file from an agent to a server yet. A draft extension is on the way, so build uploads that work today and line up with it.

This skill is built on what Sanity learned shipping uploads in Sanity MCP: four attempts, then over half a million agent uploads. The full story is in [What half a million agent uploads taught us about files in MCP](https://www.sanity.io/engineering/what-half-a-million-agent-uploads-taught-us-about-files-in-mcp).

## Rule zero: bytes never go through the model

Don't accept file contents as a base64 tool argument. Tool arguments are model output, so the model has to read the encoded file and type it back out, character by character.

- **Cost:** a 178 KB image came to about 161,000 tokens. One small image can fill a context window.
- **Corruption:** a model retyping base64 can drop or change characters, and the server stores a broken file while reporting success.
- **The only exception:** small inline files through the files extension, under the server's advertised `maxInlineBytes` (default 0).

## Pick the paths

Different clients can do different things, so plan one path per kind of source. Each path ends in the same storage step, which keeps the tools thin and makes the extension cheap to add later.

| Source | Tool shape | What the client needs |
|---|---|---|
| Public or pre-signed URL | Server fetches the URL (`*_upload_from_url`) | Nothing but the URL |
| Local or private bytes | Server hands out a one-use upload URL; client POSTs raw bytes (`*_upload_from_file`) | The bytes, and HTTP POST to your MCP origin |
| A client's own file API | Thin adapter that turns the client's temporary download URL into the URL path | Client-specific; see below |

Once a client supports the files extension, prefer it for that client and keep the others as fallbacks.

### 1. URL ingestion

Best for migrations, where most files are already public. It was the path behind Sanity's largest single job.

- **Block internal destinations.** Accept HTTPS only, and fetch through an egress proxy that refuses private and link-local ranges (Stripe's open-source Smokescreen is one option). Otherwise the tool becomes a way to probe your network. Enforce a size cap and state it in the tool description.
- **Return an operation ID right away.** Downloads and processing can take minutes, and most MCP clients close a tool call after about a minute. See "Work that outlasts the call."
- **Keep going if the client disconnects.** An accepted upload should finish and be collectable later.
- **Make retries safe.** Accept a client-supplied request key; the same key returns the existing operation instead of starting a second one.
- **Strip secrets from responses.** Don't echo signed query parameters from the source URL back into model context.

### 2. One-use upload URLs

For files that aren't public. This is the same shape as the files extension's upload targets.

- **Host the URL on your MCP server's own origin.** Some sandboxed agents can reach only the MCP host. A pre-signed URL on a separate storage host gets blocked there.
- **The URL is the authorization.** No extra `Authorization` header, so the agent needs nothing beyond its MCP session. Make it single use, give it an expiry, and return both in the tool result along with `maxBytes`.
- **Raw bytes in, a finished result out.** Tell the agent in plain words: POST the file bytes, no base64, no JSON, no multipart. Return the asset reference or ID in the POST response, ready for the next tool call.
- **Reject excess load before consuming the URL.** If you're at capacity, refuse with `Retry-After` and leave the URL valid, so the client can try again.
- **Stream to storage. Never buffer whole files.** See "Streaming in Node.js."

### 3. Client-specific file APIs

Some clients can't make HTTP requests from their sandbox but have their own file handling. ChatGPT on the web is the common case: a tool can declare a file parameter with `_meta: {"openai/fileParams": ["file"]}`, and ChatGPT passes a temporary download URL that your server then fetches through the URL path.

The costs, so you add these deliberately:

- The tool is listed for every client, not just the one that can use it, so it takes up room in every agent's context.
- It's code you maintain per client.
- Every client that ships the files extension lets you retire one of these.

Point to it from the sibling tools' descriptions ("For files in ChatGPT web, use `..._from_web_chatgpt`") so other clients don't try it.

Don't gate it on the client's name. The [MCP spec](https://modelcontextprotocol.io/specification/2026-07-28/basic) says `clientInfo` is self-reported and unverified, like an HTTP `Referer` header, and that implementations SHOULD NOT use it to change behavior or make security decisions. Register the tool for everyone and let the descriptions do the routing.

## The draft files extension

Status as of late 2026: an experimental extension (`io.modelcontextprotocol/files`) for protocol revision 2026-07-28 and later, published by the MCP maintainers in November 2026, with Claude rolling out support. **Read the current draft before implementing, because details are still changing:** https://github.com/modelcontextprotocol/experimental-ext-file-uploads

The shape of an upload:

1. The client calls the tool with file metadata only (id, MIME type, size, optional name and digest).
2. The server either rejects on metadata (quota, type, permission) or returns `upload_required` with one target per file and an opaque `requestState`.
3. The client PUTs or POSTs the bytes to each target, never following redirects.
4. The client repeats the same call with the same arguments and the `requestState`.
5. The server checks `requestState` against the tool, arguments, and caller, confirms each file arrived (and its digest, if required), then runs the tool.

How to build today so adopting it is mostly wiring:

- **Reuse your one-use upload URLs as extension targets.** Same-origin targets can use the MCP credential (`credentials: "include"` with a `path`); others must rely on their own signature (`"omit"`).
- **Keep a staging step.** Write uploads to staging and finalize after confirmation, so unconfirmed files can be deleted.
- **Advertise `x-mcp-file` on file parameters,** with a `maxSize`.
- **Use the Tasks extension for slow tools.** The upload handshake comes first; the task starts after it.
- **Keep your fallback tools** until the clients your users rely on support the extension.

Gaps in the draft to plan around (raise them with the File Uploads Working Group if they bite you):

- No server-side fetch of a client-supplied URL, so keep your URL ingestion tool.
- No way to say "I already have these bytes" from a digest, so dedupe on your side (below).
- No defined batch status for many concurrent uploads.

## Work that outlasts the call

- **Return fast.** Give back an operation ID well inside the client's timeout.
- **Batch the polling, not the uploads.** One file per upload call, many operation IDs per status call (Sanity allows 1 to 20). Checking one at a time is what trips per-client rate limits during big batches.
- **Tell the agent how to wait.** Include a `pollAfterMs` hint and say to honor `Retry-After`.
- **Say how long results live** (for example, 24 hours), and that a failed status lookup doesn't mean the upload failed.
- **Prefer Tasks or events where the client supports them.** Polling works everywhere, but a completion notice saves most of those status checks.

## Deduplicate on content

Hash every upload (Sanity uses SHA-1 and builds the asset ID from it), so the same file under any name resolves to one asset. Migrations often repeat files: logos, icons, shared images. If you accept a digest up front, you can skip the transfer entirely when you already have the bytes.

## Streaming in Node.js

Stream the incoming body straight to storage, and turn off redirects on that request:

```js
const response = await fetch(storageUploadUrl, {
  method: 'POST',
  body: incomingStream,
  duplex: 'half',
  // Undici keeps a replayable copy of a redirectable request body.
  // With redirects off, the body streams through instead of sitting in memory.
  redirect: 'error',
  signal,
})
```

In Sanity's load test, 16 concurrent 50 MiB uploads held about 800 MiB before this change and about 0.3 MiB after. Also:

- **Cap concurrent uploads per process,** and keep room for other tool calls.
- **Cancel upstream work** on timeout, abort, or an oversized body.
- **Load-test uploads alongside ordinary tool calls,** and check the ordinary calls' latency doesn't move.

## Tool descriptions

- **Disambiguate the siblings.** Each upload tool says when to use the others.
- **Say how to finish.** For example: "Attach the returned reference with `patch_documents`." An upload isn't done until the file is attached to what needed it.
- **Write errors as next steps.** "File is over 50 MiB; compress it or upload from a URL" beats "upload failed."
- **Keep schemas plain.** Some clients validate tool schemas strictly and reject the whole tool list over one regex they can't handle, so avoid exotic patterns on parameters like `filename`.
- **Don't ship a bridge that only prints instructions.** A tool that only tells agents to run a CLI elsewhere fails in sandboxes, and agents often ignore it, fall back to raw HTTP calls, and burn turns deciding.

## Measure it, and let agents tell you what's missing

- **Give agents a feedback path.** A feedback tool, or tool descriptions that ask agents to report a missing capability with their client and environment.
- **Track by tool and by client:** calls, completion rate, failure reasons (too large, source 403, rate limited), and feedback volume. Falling feedback is how you know a gap is closed, and falling usage is how you know a path can be retired (announce that as a breaking change).
- **Evaluate with prompts a user would write.** Don't name the tool or its arguments in the prompt to make an eval pass; a failure there is a finding about your tool description.

## Checklist

- [ ] No tool takes base64 file contents as an argument
- [ ] URL ingestion goes through an egress proxy that blocks internal ranges
- [ ] One-use upload URLs live on the MCP origin, expire, and accept raw bytes
- [ ] Slow work returns an operation ID; status checks are batched
- [ ] Uploads are deduplicated by content hash
- [ ] Uploads stream to storage with redirects off, under a concurrency cap
- [ ] Every upload tool names its siblings and says how to finish the job
- [ ] Each path is measured, and agents can report what they couldn't do
- [ ] The files extension draft has been read, and fallbacks stay until clients ship it
