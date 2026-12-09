# Common Pitfalls

Gotchas and common mistakes when building with `@portabletext/editor`. Each pitfall includes the problem, what you'll see, and the fix.

---

## 1. Missing `editorElementRef` on Custom Render Components

**The Problem:** Every custom render function receives an `editorElementRef` prop. If you don't attach it to the root DOM element, the editor loses track of element positions.

**The Symptom:** Selection doesn't work in custom blocks. Drag-and-drop silently fails. No error is thrown.

**The Fix:**

```tsx
// ❌ Wrong — missing ref
function MyBlock(props: BlockRenderProps) {
  return <div className="my-block">{props.children}</div>
}

// ✅ Correct — ref attached to outermost element
function MyBlock(props: BlockRenderProps) {
  return (
    <div ref={props.editorElementRef} className="my-block">
      {props.children}
    </div>
  )
}
```

This applies to all render props — blocks, children, decorators, and annotations.

---

## 2. Event Propagation: `forward` vs `raise`

**The Problem:** `forward` passes the event to *remaining* behaviors in the current chain. `raise` triggers a *fresh* lookup of all behaviors from the top.

**The Symptom:** `raise` with the same event type → infinite loop. `forward` with a different event type → event never reaches the right handler.

**The Fix:**

```ts
// ✅ Side effect + continue default handling — use forward
const loggingBehavior = defineBehavior({
  on: 'insert.text',
  actions: [
    ({ event }) => [
      effect(() => console.log('Text inserted:', event.text)),
      forward(event),
    ],
  ],
})

// ✅ Convert one event to another — use raise
const autoLinkBehavior = defineBehavior({
  on: 'clipboard.paste',
  guard: ({ event }) => {
    const text = event.originEvent.dataTransfer.getData('text/plain')
    return text?.startsWith('https://') ? text : false
  },
  actions: [
    (_, url) => [
      raise({ type: 'insert.span', text: url,
        annotations: [{ name: 'link', value: { href: url } }] }),
    ],
  ],
})

// ❌ Infinite loop — raise with same event type
actions: [({ event }) => [raise(event)]]
```

Note: `effect()` alone **stops** propagation. Combine with `forward()` to keep default behavior.

---

## 3. Schema Changes Remount the Editor

**The Problem:** `EditorProvider`'s `initialConfig` is read once on mount. If the schema object reference changes, the entire editor remounts — losing selection, undo history, and focus.

**The Symptom:** Editor flickers on parent re-render. Undo history disappears.

**The Fix:**

```tsx
const schemaDefinition = useMemo(
  () => defineSchema({
    decorators: [{ name: 'strong' }, { name: 'em' }],
    annotations: [{ name: 'link', fields: [{ name: 'href', type: 'string' }] }],
    styles: [{ name: 'normal' }, { name: 'h1' }],
  }),
  [] // stable reference — no unnecessary remounts
)

// Only change key when you WANT a full remount
<EditorProvider key={schemaVersion} initialConfig={{ schemaDefinition }}>
  <PortableTextEditable />
</EditorProvider>
```

---

## 4. Toolbar Hooks Must Be Inside `EditorProvider`

**The Problem:** All toolbar hooks consume editor context. Outside the provider = crash.

**The Symptom:** `Cannot read properties of null` or React context error on render.

**The Fix:**

```tsx
// ❌ Wrong — toolbar outside provider
<div>
  <Toolbar />
  <EditorProvider initialConfig={config}>
    <PortableTextEditable />
  </EditorProvider>
</div>

// ✅ Correct — toolbar inside provider
<EditorProvider initialConfig={config}>
  <Toolbar />
  <PortableTextEditable />
</EditorProvider>
```

Also ensure `@portabletext/toolbar` and `@portabletext/editor` use the same version.

---

## 5. Annotation Dialogs Need Special Handling

**The Problem:** `useAnnotationButton` returns a state machine with a dialog state. You must render the dialog yourself and manage transitions via the state machine.

**The Symptom:** Clicking "Add Link" does nothing, or the annotation is added without collecting input.

**The Fix:**

```tsx
function LinkButton({ schemaType }) {
  const button = useAnnotationButton({ schemaType })
  return (
    <>
      {button.snapshot.matches({ enabled: 'active' }) ? (
        <button onClick={() => button.send({ type: 'remove' })}>Remove Link</button>
      ) : (
        <button
          disabled={button.snapshot.matches('disabled')}
          onClick={() => button.send({ type: 'open dialog' })}
        >Add Link</button>
      )}
      {button.snapshot.matches({ enabled: { inactive: 'showing dialog' } }) && (
        <LinkDialog
          onSubmit={(href) => button.send({ type: 'add', annotation: { value: { href } } })}
          onClose={() => button.send({ type: 'close dialog' })}
        />
      )}
    </>
  )
}
```

Key states: `disabled`, `enabled.active`, `enabled.inactive`, `enabled.inactive.showing dialog`.

---

## 6. Nested PTE Drag Crashes

**The Problem:** Dragging content across nested PTE boundaries hard-crashes the browser tab.

**The Symptom:** Browser tab freezes and dies during drag.

**The Fix:** Unmount the inner PTE during drag, remount on release:

```tsx
function usePreventDragCrash() {
  const [key, setKey] = useState<string | undefined>(() => generateKey())
  const handlers = useMemo(() => {
    let nextKey: string | undefined
    return {
      outerMouseDown: () => {
        nextKey = generateKey()
        setKey(undefined)
        const onDragEnd = () => {
          setKey(nextKey)
          document.removeEventListener('mouseup', onDragEnd, { capture: true })
          document.removeEventListener('mouseleave', onDragEnd, { capture: true })
        }
        document.addEventListener('mouseup', onDragEnd, { capture: true })
        document.addEventListener('mouseleave', onDragEnd, { capture: true })
      },
      innerMouseDown: (e: MouseEvent) => e.stopPropagation(),
    }
  }, [])
  return { key, ...handlers }
}
```

---

## 7. PTE Empty State Behavior

**The Problem:** When the last block is emptied, PTE may detect the value as "pristine" and unset the entire array.

**The Symptom:** Custom metadata disappears after select-all delete.

**The Fix:** Clear custom fields *before* forwarding the delete:

```ts
const retainFieldsBehavior = defineBehavior({
  on: 'delete.all',
  guard: ({ snapshot }) => {
    const blocks = snapshot.context.value
    const keys = blocks?.map((b) => b._key).filter(Boolean) ?? []
    return keys.length > 0 ? { keys } : false
  },
  actions: [
    ({ event }, { keys }) => [
      ...keys.map((key) => execute({
        type: 'block.unset', at: [{ _key: key }], props: ['_map'],
      })),
      forward(event),
    ],
  ],
})
```

---

## 8. Overlapping Annotations

**The Problem:** PTE prevents overlapping annotations of the same type by default.

**The Symptom:** Adding a comment to already-commented text silently fails.

**The Fix:** Use `execute` instead of `raise` to bypass the overlap guard:

```tsx
function CommentsPlugin() {
  const behaviors = useMemo(() => [
    defineBehavior({
      on: 'annotation.add',
      guard: ({ event }) => event.annotation.name === 'comment',
      actions: [({ event }) => [execute(event)]],
    }),
  ], [])
  useRegisterBehaviors(behaviors)
  return null
}
```

---

## 9. Custom Events Must Be Typed

**The Problem:** Custom behavior events aren't known to TypeScript.

**The Symptom:** Type error on `editor.send({ type: 'custom.my-event' })`.

**The Fix:**

```ts
import type { CustomBehaviorEvent } from '@portabletext/editor'

type SaveEvent = CustomBehaviorEvent<{ documentId: string }, 'save'>

const saveBehavior = defineBehavior({
  on: 'custom.save',
  actions: [
    ({ event }) => [
      effect(async () => {
        await saveDocument((event as SaveEvent).documentId)
      }),
    ],
  ],
})

editor.send({ type: 'custom.save', documentId: 'doc-123' } as any)
```

---

## 10. Paste Handling Order

**The Problem:** Using both legacy `onPaste` prop and behavior-based `clipboard.paste` creates unpredictable ordering.

**The Fix:** Choose one approach. Prefer behaviors for new code:

```tsx
// ✅ Behaviors only
const pasteBehavior = defineBehavior({
  on: 'clipboard.paste',
  guard: ({ event }) => {
    const html = event.originEvent.dataTransfer.getData('text/html')
    return html ? { html } : false
  },
  actions: [
    (_, { html }) => [raise({ type: 'insert.blocks', blocks: htmlToPortableText(html) })],
  ],
})
```

---

## 11. Block Object Focus

**The Problem:** Block objects don't automatically receive focus when inserted or clicked.

**The Symptom:** Inserting a block object leaves focus in the text above. No visual selection indicator.

**The Fix:** Use the `selected` prop from render props:

```tsx
function ImageBlock(props: BlockRenderProps) {
  return (
    <div
      ref={props.editorElementRef}
      className={`image-block ${props.selected ? 'ring-2 ring-blue-500' : ''}`}
    >
      {props.children}
    </div>
  )
}
```

---

## 12. Slate Internals Leak in Error Messages

**The Problem:** The editor vendors Slate.js internally. Installing `slate` separately causes version conflicts.

**The Symptom:** Error messages mentioning "Slate" or `Cannot resolve a Slate node`. Two copies of Slate in your bundle.

**The Fix:** Don't install `slate`. Use the editor's exports:

```ts
// ❌ Don't do this
import { Node, Element } from 'slate'

// ✅ Use Portable Text types
import type { PortableTextBlock, PortableTextChild } from '@portabletext/editor'
```
