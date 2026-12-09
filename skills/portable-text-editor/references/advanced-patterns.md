# Advanced PTE Patterns

> Canvas workarounds, nested editors, paste handling, collaboration, and ephemeral state patterns.
> These are the hardest-won patterns — most solve problems you'll only discover at production scale.

## Table of Contents

1. [⚠️ Nested PTE Inside Block Objects](#1-nested-pte-inside-block-objects)
2. [⚠️ Drag Crash Workaround](#2-drag-crash-workaround)
3. [⚠️ Inline Ghost Text via DOM Portal Injection](#3-inline-ghost-text-via-dom-portal-injection)
4. [⚠️ Custom PTE Fields for Ephemeral State](#4-custom-pte-fields-for-ephemeral-state)
5. [⚠️ PTE "Pristine Empty State" Workaround](#5-pte-pristine-empty-state-workaround)
6. [⚠️ Overlapping Annotation Bypass](#6-overlapping-annotation-bypass)
7. [Paste Handling](#7-paste-handling)
8. [Collaboration / Presence](#8-collaboration--presence)
9. [⚠️ Mapping Field Cleanup on Delete](#9-mapping-field-cleanup-on-delete)

---

## 1. ⚠️ Nested PTE Inside Block Objects

**What**: Rendering a full second PTE editor instance inside a custom block object.

**Why this is needed**: PTE doesn't natively support rich text inside block objects. If you need editable rich text within a code block, callout, or any compound block, you must nest a completely separate PTE instance with its own context.

### The Pattern

```tsx
// CodeBlock.tsx — A block object containing a nested PTE
export function CodeBlock(props: BlockProps) {
  const outerEditor = useEditor()
  const { codeMember, onCodeChange } = useCodeMember(blockKey)

  return (
    <ObjectBlockContainer>
      <div className={classes.codePte}>
        {/* Completely separate EditorProvider context */}
        <CanvasInputProvider
          fieldMember={codeMember}
          initialOnChange={onCodeChange}
        >
          <CodeInputPlugins blockKey={blockKey} outerEditor={outerEditor} />
          <CanvasInput key={key} />
        </CanvasInputProvider>
      </div>
    </ObjectBlockContainer>
  )
}
```

### Key Architecture Points

The inner PTE is **completely independent** from the outer PTE:

| Aspect | Outer PTE | Inner PTE (Code Block) |
|--------|-----------|----------------------|
| Schema | Full (annotations, decorators, lists, styles) | Stripped down (plain text blocks only) |
| Plugins | `ContentEditorPlugins` | `CodeInputPlugins` |
| Store | Main Zustand store | Separate store instance |
| EditorProvider | Document-level | Block-level |

The inner schema is intentionally minimal:

```typescript
// Code block PTE schema — plain text only
defineArrayMember({
  type: 'block',
  marks: { annotations: [], decorators: [] },
  lists: [],
  styles: [],
})
```

---

## 2. ⚠️ Drag Crash Workaround

**What**: Preventing browser tab crashes when users drag across nested PTE boundaries.

**Why this is needed**: When a user starts a drag operation in the outer PTE and drags across a nested PTE boundary, the two Slate instances' drag behaviors conflict and **hard crash the browser tab**.

### The `usePreventDragCrash` Hook

```typescript
function usePreventDragCrash() {
  const [key, setKey] = useState<string | undefined>(() => keyGenerator())

  const { outerMouseDown, innerMouseDown } = useMemo(() => {
    let nextKey: string | undefined
    return {
      outerMouseDown: () => {
        nextKey = keyGenerator()
        setKey(undefined)  // unmount inner PTE immediately
        const possibleDragEnd = () => {
          setKey(nextKey)  // remount with new key
          document.removeEventListener('mouseup', possibleDragEnd, { capture: true })
          document.removeEventListener('mouseleave', possibleDragEnd, { capture: true })
        }
        document.addEventListener('mouseup', possibleDragEnd, { capture: true })
        document.addEventListener('mouseleave', possibleDragEnd, { capture: true })
      },
      innerMouseDown(e: MouseEvent) {
        e.stopPropagation()  // prevent outer from seeing code editing clicks
      },
    }
  }, [])

  return { key, outerMouseDown, innerMouseDown }
}
```

### How It's Used

```tsx
function CodeBlock(props: BlockProps) {
  const { key, outerMouseDown, innerMouseDown } = usePreventDragCrash()

  return (
    <div onMouseDown={outerMouseDown}>
      <div onMouseDown={innerMouseDown}>
        {/* key=undefined unmounts, new key remounts fresh */}
        {key && (
          <CanvasInputProvider ...>
            <CanvasInput key={key} />
          </CanvasInputProvider>
        )}
      </div>
    </div>
  )
}
```

### How It Works

1. **Outer `mousedown`**: Unmounts the inner PTE by setting `key` to `undefined`
2. **`mouseup` / `mouseleave`**: Remounts with a **new key**, forcing a fresh instance
3. **Inner `mousedown`**: Calls `stopPropagation()` so normal editing clicks don't trigger the outer unmount

---

## 3. ⚠️ Inline Ghost Text via DOM Portal Injection

**What**: Rendering AI autocomplete suggestions ("ghost text") inline within PTE content.

**Why this is needed**: PTE controls its own DOM rendering via Slate. You can't insert arbitrary React components into the rendered text flow through normal means.

### The DOM Injection Pattern

```tsx
useEffect(() => {
  // 1. Create INLINE continuation target (same line as cursor)
  if (child?._key) {
    const target = document.querySelector(
      `[data-block-key="${block._key}"] [data-child-key="${child._key}"]`,
    )
    const targetElement = document.createElement('span')
    targetElement.contentEditable = 'false'
    inlineContinuationTarget = target?.appendChild(targetElement)
  }

  // 2. Create BLOCK continuation target (new line after current block)
  const target = document.querySelector(`[data-block-key="${block._key}"]`)
    ?.closest('[data-slate-node="element"]')
  const targetElement = document.createElement('div')
  targetElement.contentEditable = 'false'
  blockContinuationTarget = target?.insertAdjacentElement('afterend', targetElement)
}, [editor, newBlock])

// 3. Render React content into the injected DOM element
return createPortal(
  newBlock ? component : <span>{component}</span>,
  continuationTargetElement,
)
```

### Critical Details

- **`contentEditable = 'false'`** on all injected elements — prevents PTE/Slate from treating ghost text as editable content
- **`createPortal`** — lets you render full React components into manually created DOM nodes
- **Cleanup** — the `useEffect` return function must remove injected elements to prevent DOM leaks

---

## 4. ⚠️ Custom PTE Fields for Ephemeral State

**What**: Adding underscore-prefixed fields to PTE blocks that store transient state without polluting the persisted schema.

### Defining Custom Fields

```typescript
export const commonPteFieldOptions = {
  customPteFields: [
    { type: 'object', name: '_map', title: 'Mapping' },
    { type: 'object', name: '_aiTask', title: 'Task' },
    { type: 'string', name: '_taskId', title: 'Task id' },
  ],
}
```

### Key Behaviors

- **Underscore prefix** → PTE strips these fields on copy/paste, keeping clipboard clean
- **Participate in behavior system** → can be set/unset via `block.set` and `block.unset` actions
- **Travel with blocks** → unlike external state, custom fields survive block moves, splits, and merges

---

## 5. ⚠️ PTE "Pristine Empty State" Workaround

**What**: Preventing PTE from destroying the entire block array when the last block is emptied.

**Why this is needed**: When you delete all text from a single block that has no custom properties, PTE emits an `unset` patch for the **entire array** — not just the block content.

### The Fix: Set an Empty Custom Prop Before Delete

```typescript
if (boundaryMapping && isSingleBlock && focusBlock && !hasExistingMap) {
  return [
    // Set empty _map FIRST — marks block as "not pristine"
    raise({
      type: 'block.set',
      at: [{ _key: focusBlock._key }],
      props: { _map: {} },
    }),
    // THEN perform the delete
    deleteAction,
  ]
}
```

---

## 6. ⚠️ Overlapping Annotation Bypass

**What**: Allowing multiple annotations of the same type to overlap on the same text range.

**Why this is needed**: PTE normally prevents overlapping annotations. For comments, overlapping is essential: multiple people should be able to comment on the same text.

### The Fix: Use `execute` Instead of `raise`

```typescript
export function CommentsPlugin() {
  const behaviors = useMemo(() => [
    defineBehavior({
      on: 'annotation.add',
      guard: ({ event }) =>
        event.annotation.name === commentAnnotationTypeName,
      actions: [
        ({ event }) => [execute(event)],  // execute bypasses all guards!
      ],
    }),
  ], [])

  useRegisterBehaviors(behaviors)
  return null
}
```

### `execute` vs `raise` vs `forward`

| Action | Behavior |
|--------|----------|
| `raise(event)` | Triggers a fresh lookup of ALL behaviors — other guards can intercept and block |
| `forward(event)` | Passes to the next behavior in the chain |
| `execute(event)` | **Directly executes** the event, bypassing ALL behavior matching and guards |

⚠️ Only use `execute` when you understand exactly which guard you're bypassing.

---

## 7. Paste Handling

### Modern Behavior-Based Paste (Recommended)

```typescript
const customPasteBehavior = defineBehavior({
  on: 'clipboard.paste',
  guard: ({ event }) => {
    const text = event.originEvent.dataTransfer.getData('text/plain')
    return text?.startsWith('https://') ? text : false
  },
  actions: [
    (_, url) => [
      raise({
        type: 'insert.span',
        text: url,
        annotations: [{ name: 'link', value: { href: url } }],
      }),
    ],
  ],
})
```

### URL Paste on Selected Text → Link Annotation

```typescript
defineBehavior({
  on: 'clipboard.paste',
  guard: ({ snapshot, event }) => {
    const selectionCollapsed = selectors.isSelectionCollapsed(snapshot)
    const text = event.originEvent.dataTransfer.getData('text/plain')
    const url = isUrl(text) ? text : undefined
    if (url && !selectionCollapsed) return { annotation: { name: 'link', value: { href: url } } }
    return false
  },
  actions: [
    (_, { annotation }) => [raise({ type: 'annotation.add', annotation })],
  ],
})
```

---

## 8. Collaboration / Presence

### Range Decorations for Presence Cursors

```typescript
const decorations = currentPresence.map((presence) => ({
  component: ({ children }) => (
    <UserPresenceCursor user={presence.user}>
      {children}
    </UserPresenceCursor>
  ),
  selection: {
    focus: presence.selection.focus,
    anchor: presence.selection.focus,
  },
  onMoved: handleRangeDecorationMoved,
  payload: { sessionId: presence.sessionId },
}))
```

Range decorations are the recommended way to render any visual overlay that shouldn't affect document data: presence cursors, comment highlights, search results.

---

## 9. ⚠️ Mapping Field Cleanup on Delete

**What**: Explicitly unsetting `_map` fields on all blocks before a full-document delete.

```typescript
const clearActions = blockKeys.map((key) =>
  execute({
    type: 'block.unset',
    at: [{ _key: key }],
    props: ['_map'],
  }),
)
return [...clearActions, forward(event)]
```

---

## Summary: When to Use Each Pattern

| Pattern | Use When |
|---------|----------|
| Nested PTE | You need editable rich text inside a block object |
| Drag crash workaround | You have nested PTE instances (always pair with nested PTE) |
| DOM portal injection | You need to render UI inline within PTE content flow |
| Custom PTE fields | You need transient state that travels with blocks |
| Pristine empty workaround | Custom fields + single-block empty state |
| `execute` bypass | PTE guards block a legitimate operation |
| Behavior-based paste | Custom paste handling (prefer over legacy `onPaste`) |
| Range decorations | Visual overlays (presence, comments, highlights) |
| Mapping cleanup | Custom fields + full-document delete |
