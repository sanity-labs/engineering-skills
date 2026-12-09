---
name: portable-text-editor
description: >
  Use this skill whenever building, configuring, or debugging a Portable Text editor with `@portabletext/editor`. Trigger on ANY mention of: Portable Text editor, PTE, rich text editor (in Sanity/PT context), `@portabletext/editor`, `@portabletext/schema`, `@portabletext/toolbar`, EditorProvider, PortableTextEditor, defineSchema, editor behaviors, input rules, custom blocks, custom marks, decorators, annotations, inline objects, editor toolbar, style selectors, nested editors, paste handling, collaboration, ghost text, or editor drag-and-drop issues.
version: 2026-07-22
tags:
  - portable-text
  - editor
  - react
  - slate
visibility: shareable
---


# Portable Text Editor

Build production-quality rich text editors with `@portabletext/editor`.

## When to use this skill

- Building a new Portable Text editor from scratch
- Adding custom block types, marks, decorators, or inline objects
- Creating editor toolbars, menus, or style selectors
- Extending editor behavior with plugins or input rules
- Implementing paste handling, collaboration, or ghost text
- Debugging editor issues (drag crashes, nested PTE, focus problems)
- Working with `sanity-io/canvas` or any `@portabletext/editor` implementation

## Three pillars: Schema → Editor → Toolbar

Everything starts with the schema. The editor renders what the schema allows. The toolbar reflects what the editor supports.

```tsx
// 1. SCHEMA — defines what content is allowed
import { defineSchema } from '@portabletext/editor'

const schemaDefinition = defineSchema({
  decorators: [{name: 'strong'}, {name: 'em'}],
  styles: [{name: 'normal'}, {name: 'h1'}, {name: 'h2'}],
  lists: [{name: 'bullet'}, {name: 'number'}],
  annotations: [],
  inlineObjects: [],
  blockObjects: [],
})

// 2. EDITOR — renders the editing surface
import { EditorProvider, EditorEventListener, PortableTextEditable } from '@portabletext/editor'

<EditorProvider initialConfig={{ schemaDefinition }}>
  <EditorEventListener on={handleEvent} />
  <PortableTextEditable />  {/* The actual editable surface */}
</EditorProvider>

// 3. TOOLBAR — uses hooks to read/write editor state
import { useEditor } from '@portabletext/editor'
const editor = useEditor()  // Access editor inside EditorProvider
```

## Reference files — load what you need

### Core setup and API
→ references/editor-api.md
**Load when**: Setting up an editor, understanding EditorProvider props, working with hooks (`useEditor`, `useEditorSelector`), handling events (`onChange`, `onMutation`, `onPatch`), or defining schemas with `defineSchema()`.

### Custom blocks and marks
→ references/custom-blocks-and-marks.md
**Load when**: Adding custom block types (images, code blocks, callouts), custom decorators (highlight, underline), annotations (links, comments), or inline objects (mentions, variables). Covers `renderBlock`, `renderDecorator`, `renderAnnotation`, `renderInlineObject` props.

### Behavior system (plugins)
→ references/behavior-system.md
**Load when**: Extending editor behavior — input rules (markdown shortcuts, auto-formatting), custom keyboard shortcuts, intercepting/modifying editor actions, or creating reusable editor plugins. The behavior system is the PRIMARY extension mechanism. Use `defineBehavior()` and `raise()`.

### Toolbar and UI
→ references/toolbar-and-ui.md
**Load when**: Building toolbar buttons, dropdown menus, style selectors, or any editor UI that reads/writes editor state. Covers `@portabletext/toolbar` hooks and patterns for active state detection.

### Advanced patterns
→ references/advanced-patterns.md
**Load when**: Implementing nested Portable Text editors, custom paste handling, real-time collaboration, ghost text / AI completions, or working around drag-and-drop crash bugs. Includes patterns from `sanity-io/canvas`.

### Common pitfalls
→ references/common-pitfalls.md
**Load when**: Something isn't working as expected. Covers schema mismatches, event handling gotchas, focus management issues, rendering mistakes, and the most common bugs developers hit.

## Quick-start patterns

### "I need a basic rich text editor"

1. Read → references/editor-api.md
2. Define schema with `defineSchema()` — choose your styles, decorators, lists
3. Wrap with `EditorProvider`, add `EditorEventListener` for change tracking
4. Render `PortableTextEditable` — that's your editing surface
5. Wire up state management in the event listener (`onChange` → save to your store)

### "I need custom blocks/marks"

1. Read → references/editor-api.md (setup), then → references/custom-blocks-and-marks.md
2. Add entries to `blockObjects`, `inlineObjects`, `annotations`, or `decorators` in your schema
3. Implement render components via `renderBlock`, `renderInlineObject`, etc. on `PortableTextEditable`
4. For block objects with editing UI, use `renderBlockActions` or modal patterns
5. Add toolbar buttons — read → references/toolbar-and-ui.md

### "I need to extend editor behavior"

1. Read → references/behavior-system.md
2. Use `defineBehavior()` to create a behavior with `on` handlers
3. Match events with guards, then `raise()` new actions or `execute()` effects
4. Pass behaviors to `EditorProvider` via the `behaviors` prop
5. For input rules (e.g., `# ` → heading), use `raise('insert.text')` pattern with regex matching
6. For complex plugins, compose multiple behaviors together

## Key things to remember

- **Schema-first**: If it's not in the schema, the editor won't support it
- **Behaviors over hacks**: Never manipulate Slate directly — use the behavior system
- **`useEditor()` inside provider only**: The `useEditor` hook must be called inside `EditorProvider`
- **Events are the API**: Use `EditorEventListener` to react to changes, not DOM events
- **Check pitfalls first**: If debugging, start with → references/common-pitfalls.md

