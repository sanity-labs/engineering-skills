# Behavior System

The behavior system is the **primary extension mechanism** for the Portable Text Editor. It replaces traditional plugin architectures with a declarative, event-driven model where behaviors intercept editor events and control how they're handled.

## Table of Contents

- [Overview](#overview)
- [defineBehavior() — The Core API](#definebehavior--the-core-api)
- [Action Types](#action-types)
- [Built-in Events](#built-in-events)
- [Registering Behaviors](#registering-behaviors)
- [Real-World Examples from Canvas](#real-world-examples-from-canvas)
- [Custom Events](#custom-events)
- [Plugin Pattern — Behaviors as React Components](#plugin-pattern--behaviors-as-react-components)

---

## Overview

Instead of a traditional plugin system with lifecycle hooks, the PTE uses **behaviors** — small, composable units that each handle one concern. Each behavior declares:

1. **What event** it cares about (`on`)
2. **Under what conditions** it should activate (`guard`)
3. **What to do** when it matches (`actions`)

Behaviors form a **chain**. When an event fires, the editor walks the behavior list in order. The first behavior whose guard returns truthy "wins" — its actions run, and propagation stops (unless the action explicitly forwards the event).

```
Event fires → Walk behavior chain → First matching guard wins → Execute actions
```

---

## defineBehavior() — The Core API

```ts
import {
  defineBehavior,
  execute,
  forward,
  raise,
  effect,
} from '@portabletext/editor/behaviors'
```

### Signature

```ts
const myBehavior = defineBehavior({
  // Which event to intercept
  on: 'insert.text',

  // Optional: return false to skip, or return context data
  guard: ({ event, snapshot }) => {
    if (event.text === 'a') {
      return { replacement: 'A' } // truthy = match, value passed to actions
    }
    return false // falsy = skip this behavior
  },

  // Array of action functions
  actions: [
    ({ event, snapshot }, guardData) => [
      execute({ type: 'insert.text', text: guardData.replacement }),
    ],
  ],
})
```

### The `guard` Function

The guard serves two purposes:
1. **Conditional matching** — return `false` to skip this behavior
2. **Data extraction** — return an object to pass computed data to actions

```ts
// Guard that extracts data for actions
guard: ({ event, snapshot }) => {
  const { metaKey, ctrlKey, key } = event.originEvent
  if ((metaKey || ctrlKey) && key === 'k') {
    const activeAnnotations = snapshot.context.selection
      ? getActiveAnnotations(snapshot)
      : []
    return { hasLink: activeAnnotations.some(a => a._type === 'link') }
  }
  return false
}
```

---

## Action Types

### `execute` — Run Immediately

Executes an editor action **directly**, bypassing the behavior chain entirely.

```ts
execute({ type: 'insert.text', text: 'Hello' })
execute({ type: 'delete.backward' })
```

### `forward` — Continue the Chain

Passes the event to the **next behavior** in the chain.

```ts
forward(event)
forward({ ...event, text: event.text.toUpperCase() })
```

### `raise` — Emit a New Event

Triggers a **fresh event cycle** — the new event starts at the top of the behavior chain.

```ts
raise({ type: 'style.toggle', style: 'h1' })
raise({ type: 'insert.block object', blockObject: { name: 'divider' }, placement: 'auto' })
```

### `effect` — Side Effects

Runs a side-effect function. When `effect` is the **only** action returned, it stops event propagation.

```ts
effect(() => {
  document.querySelector('.toolbar')?.scrollIntoView()
})

effect(async ({ send }) => {
  await saveDocument(documentId)
  send({ type: 'custom.saved' })
})
```

### Combining Actions

```ts
actions: [
  ({ event }) => [
    execute({ type: 'delete.backward' }),
    raise({ type: 'style.toggle', style: 'h1' }),
    effect(() => analytics.track('heading-created')),
  ],
]
```

---

## Built-in Events

### Keyboard Events

| Event | Payload | Description |
|-------|---------|-------------|
| `key.down` | `{ originEvent: KeyboardEvent }` | Key pressed down |
| `key.up` | `{ originEvent: KeyboardEvent }` | Key released |

### Insert Events

| Event | Payload | Description |
|-------|---------|-------------|
| `insert.text` | `{ text: string }` | Text being inserted |
| `insert.block object` | `{ blockObject: { name: string }, placement: string }` | Block object insertion |
| `insert.inline object` | `{ inlineObject: { name: string } }` | Inline object insertion |

### Delete Events

| Event | Payload | Description |
|-------|---------|-------------|
| `delete.backward` | `{}` | Backspace |
| `delete.forward` | `{}` | Delete key |
| `delete.block` | `{ blockKey: string }` | Delete an entire block |

### Paste Events

| Event | Payload | Description |
|-------|---------|-------------|
| `paste` | `{ originEvent: ClipboardEvent }` | Content pasted from clipboard |

### Toggle Events

| Event | Payload | Description |
|-------|---------|-------------|
| `style.toggle` | `{ style: string }` | Toggle block style |
| `decorator.toggle` | `{ decorator: string }` | Toggle inline decorator |
| `annotation.toggle` | `{ annotation: { name: string } }` | Toggle annotation |
| `list.toggle` | `{ list: string }` | Toggle list type |
| `list.increment.level` | `{}` | Increase list indent |
| `list.decrement.level` | `{}` | Decrease list indent |

---

## Registering Behaviors

### Option 1: BehaviorPlugin Component (Recommended)

```tsx
import { BehaviorPlugin } from '@portabletext/editor/plugins'

<EditorProvider initialConfig={config}>
  <BehaviorPlugin behaviors={[myBehavior, anotherBehavior]} />
  <PortableTextEditable />
</EditorProvider>
```

### Option 2: Imperative Registration

```tsx
const editor = useEditor()

useEffect(() => {
  const unregister = editor.registerBehavior({ behavior: myBehavior })
  return unregister
}, [editor])
```

### Ordering and Priority

Behaviors are evaluated **in registration order**. The first behavior whose guard matches wins.

```tsx
<EditorProvider initialConfig={config}>
  {/* Highest priority — custom overrides */}
  <BehaviorPlugin behaviors={[customPasteBehavior]} />
  {/* Lower priority — input rules */}
  <BehaviorPlugin behaviors={[markdownShortcuts]} />
  <PortableTextEditable />
</EditorProvider>
```

---

## Real-World Examples from Canvas

### Input Rules — Markdown Shortcuts

```ts
import { defineInputRule } from '@portabletext/plugin-input-rule'

// "# " at start of line → H1
const headingRule = defineInputRule({
  on: /^#\s$/,
  actions: [
    ({ event }) => [
      raise({ type: 'delete.text', at: event.matches[0].selection }),
      raise({ type: 'style.toggle', style: 'h1' }),
    ],
  ],
})

// "- " → bullet list
const bulletRule = defineInputRule({
  on: /^-\s$/,
  actions: [
    ({ event }) => [
      raise({ type: 'delete.text', at: event.matches[0].selection }),
      raise({ type: 'list.toggle', list: 'bullet' }),
    ],
  ],
})

// "---" → horizontal rule
const dividerRule = defineInputRule({
  on: /^---$/,
  actions: [
    ({ event }) => [
      raise({ type: 'delete.text', at: event.matches[0].selection }),
      raise({ type: 'insert.block object', blockObject: { name: 'divider' }, placement: 'auto' }),
    ],
  ],
})
```

### Paste Link Behavior

```ts
const pasteLinkBehavior = defineBehavior({
  on: 'paste',
  guard: ({ event, snapshot }) => {
    const text = event.originEvent.clipboardData?.getData('text/plain')
    const hasSelection = snapshot.context.selection &&
      !isCollapsedSelection(snapshot.context.selection)
    if (text && isUrl(text) && hasSelection) {
      return { url: text }
    }
    return false
  },
  actions: [
    (_, { url }) => [
      raise({
        type: 'annotation.toggle',
        annotation: { name: 'link', value: { href: url } },
      }),
    ],
  ],
})
```

---

## Custom Events

```ts
import { CustomBehaviorEvent } from '@portabletext/editor'

type SaveEvent = CustomBehaviorEvent<{ documentId: string }, 'save'>
// Creates event type: 'custom.save'
```

```ts
const editor = useEditor()
editor.send({ type: 'custom.save', documentId: 'doc-123' })
```

---

## Plugin Pattern — Behaviors as React Components

```tsx
function MyPlugin({ config }) {
  const behaviors = useMemo(
    () => [
      defineBehavior({
        on: 'insert.text',
        guard: ({ event }) => event.text === config.trigger,
        actions: [
          () => [raise({ type: 'style.toggle', style: config.style })],
        ],
      }),
    ],
    [config.trigger, config.style]
  )

  useRegisterBehaviors(behaviors)
  return null
}
```

### Composition

```tsx
<EditorProvider initialConfig={config}>
  <InputRulePlugin rules={markdownRules} />
  <LinkPlugin />
  <CodeBlockSelectPlugin />
  <AiAutocompletePlugin />
  <PortableTextEditable />
</EditorProvider>
```
