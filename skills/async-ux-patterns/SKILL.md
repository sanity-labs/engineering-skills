---
name: async-ux-patterns
description: >
  Review how Sanity UI behaves across states in real-time, async and long-lived apps: loading that looks like empty or no access, jobs shown as failed while running, expired sessions that lose work, stale data, lists that don't scale, inconsistent modal dismissal, errors with no details or next step, silent permission failures. Use when reviewing a PR, design or screenshot you already have, or planning a new view. To take a screenshot, open or click through a running page, use browser-vision instead. For the wording of an error, dialog, empty state or button, use product-copy.
version: 2026-12-09
tags:
  - ux
  - studio
  - dashboard
  - real-time
  - review
  - rnd
visibility: shareable
publicMirror: true
publicCategory: rnd-eng
---

# Async and real-time UX patterns

Sanity's apps are real-time, multiplayer and long-lived. Tabs stay open for days, data streams in, sessions expire, and jobs run in the background. That creates a set of UI failure modes that rarely show up in a quick local test with seeded data and a fresh login.

Use this skill when building or reviewing a view, a PR, a design or a screenshot of Studio, Dashboard, Workbench, Media Library, Canvas, Context, Horizon, or any App SDK app.

## How to review

1. List the states the view can be in: loading, partial, empty, no access, error, stale, disconnected, logged out, in progress (async job) and done.
2. Check each state against the patterns below. The core rule: never render one state with another state's UI.
3. Report findings in the format at the end. Run the `product-copy` skill on any copy you flag. 

## The patterns

### 1. Fallback shown as the loading state

- **Symptom:** "Not found", "No access", "Empty" or "Failed" while data is still on its way.
- **Seen in:** the content release view lists every document as type "Not found" before documents load. The Workflows view reports a queued or running effect as "didn't finish" and offers "Run the step again", which would start a duplicate run.
- **Check:** separate "not known yet" (undefined) from "known to be absent" (null). Use skeletons for unknown. Treat queued, pending and running as their own states, never mapped to failed. Disable retry while a job runs.

### 2. Expired sessions and auth drift

- **Symptom:** the app crashes to a logged-out screen and unsaved input is lost. Logging in on one surface doesn't reach embedded apps or other tabs. The login screen suggests the wrong "last used" method.
- **Seen in:** Studio inside Dashboard crashed on an EventSource connection failure after the session expired, losing typed content. Logging in from a sticky tab authed the Dashboard but not the app inside it.
- **Check:** on 401 or a dropped listener, keep the UI mounted, save input locally, offer re-auth inline and resume. Share auth state across tabs and iframes. Never throw away user input on an auth failure.

### 3. Stale state

- **Symptom:** you have to reload to see changes. A tab open for days runs an old app version.
- **Seen in:** a document in a content release didn't appear in the release view until a reload.
- **Check:** subscribe instead of fetching once for anything other people or agents can change. Show a reconnecting state when a listener drops. Offer "New version available. Reload?" for deployed apps.

### 4. Lists that don't scale

- **Symptom:** the list was designed with a handful of items in mind and never pressure tested with real numbers. No search or filter, no cue that it scrolls, tiny touch targets.
- **Seen in:** the Dashboard apps list (an app looked gone until you scrolled), workspaces you can't search or pin, the reference field search with no type filter.
- **Check:** test with 10x the items in your seed data, and with the numbers your largest customers have. Any list past about 10 items gets search, and type filters where items have types. Show that a list scrolls (fade or a partly visible item). Add pinning for things people open daily. Keep touch targets usable on mobile.

### 5. Hidden scroll and content out of view

- **Symptom:** fields, changes or actions hidden below the fold with no indicator. Modals that scroll without any hint that they do.
- **Seen in:** an annotation modal that looked like one field (the rest was below the fold), compare versions with changes below the fold and no hint, a comment popover covering the formatting toolbar.
- **Check:** first ask whether a scrolling modal is the right container at all. Long or nested forms often work better as a panel, a full view or a step-by-step flow. If it has to scroll, show that it does (fade or a partly visible next field) and keep actions in sticky headers or footers. Indicate off-screen changes. Test narrow viewports, including split panes on desktop.

### 6. Inconsistent dismissal

- **Symptom:** one modal closes with X, another with a Close button, a third on click outside. Nested modals trap you.
- **Seen in:** annotation within annotation in the Portable Text editor: hierarchy unclear, close button scrolled out of view, click outside didn't close.
- **Check:** Escape and a visible close control always work. Click outside closes only non-destructive dialogs without unsaved input. Nested dialogs show their hierarchy and close one level at a time.

### 7. Errors without a next step

- **Symptom:** raw or generic errors, details you can copy but not read.
- **Seen in:** "`projectId` can only contain only a-z, 0-9 and dashes" next to a clearer "This studio isn't configured with a valid project ID". Error details only available through a copy button.
- **Check:** say what happened, why, and what to do next, with a link to where to do it. Use progressive disclosure: a human summary first, then "View details" inline, plus copy.

### 8. Silent permission failures

- **Symptom:** a button does nothing, and the reason is only in the console.
- **Seen in:** an "Add secret" button that did nothing for an SSO user, with "project user not found" in the console.
- **Check:** check permissions before showing an action. Disable it with a reason, or explain on failure and say who can grant access.

### 9. Destructive or irreversible actions without context

- **Symptom:** you confirm something without seeing what it affects, or can't undo a permanent choice.
- **Seen in:** "Discard changes" that doesn't show what or whose changes go away. Choosing a permanent org slug with no guard.
- **Check:** show what's affected (diff, authors, count). Say plainly when something can't be undone and add a deliberate confirm step. Prefer undo where possible.

## How to test for these

- Throttle the network and watch the first second of every view.
- Delete the session cookie mid-edit, then keep typing.
- Open two tabs, change something in one and watch the other.
- Seed lists with 500 items.
- Set the viewport to 400px wide.
- Remove a role from your test user and click everything.
- Leave a tab open overnight, deploy, then use it.

## Output format

Report each finding as one row:

| Pattern | Where | What happens | What should happen | Severity |
| --- | --- | --- | --- | --- |

Severity is one of: **blocks** (lost work, wrong action, dead end), **hurts** (confusion, extra steps) or **polish**. Lead with blocks. Skip patterns that don't apply instead of marking them as passed.
