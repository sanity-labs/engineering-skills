# Toolbar Hooks & UI Patterns

Reference for building toolbars and menus with `@portabletext/toolbar` and Canvas-style UI patterns.

## Table of Contents

- [1. @portabletext/toolbar Overview](#1-portabletexttoolbar-overview)
- [2. Hook Return Values — The Snapshot Pattern](#2-hook-return-values--the-snapshot-pattern)
- [3. useDecoratorButton](#3-usedecoratorbutton)
- [4. useAnnotationButton](#4-useannotationbutton)
- [5. useStyleSelector](#5-usestyleselector)
- [6. useListButton](#6-uselistbutton)
- [7. useInlineObjectButton](#7-useinlineobjectbutton)
- [8. useBlockObjectButton](#8-useblockobjectbutton)
- [9. useToolbarSchema](#9-usetoolbarschema)
- [10. Building a Complete Toolbar](#10-building-a-complete-toolbar)
- [11. Canvas Toolbar Patterns](#11-canvas-toolbar-patterns)
- [12. Keyboard Shortcuts via Behaviors](#12-keyboard-shortcuts-via-behaviors)
- [13. Dynamic Schema-Driven Toolbar](#13-dynamic-schema-driven-toolbar)

---

## 1. @portabletext/toolbar Overview

The `@portabletext/toolbar` package provides **state-machine-powered React hooks** for building toolbar UI.

**What it provides:**
- Hooks for every schema element type (decorators, annotations, styles, lists, objects)
- Automatic enabled/disabled/active state management via XState
- Dialog lifecycle management for annotations and objects
- Schema introspection for building dynamic toolbars

**What it does NOT provide:**
- Pre-built UI components — you bring your own buttons, dropdowns, and popovers
- Keyboard shortcut wiring — use behaviors for that

```bash
npm install @portabletext/toolbar @portabletext/editor
```

All hooks must be used inside an `<EditorProvider>`.

---

## 2. Hook Return Values — The Snapshot Pattern

Every toolbar hook returns an **XState actor** with `snapshot` and `send`:

```ts
const button = useDecoratorButton({ schemaType })

// Read state via snapshot.matches()
button.snapshot.matches('disabled')              // Button cannot be used
button.snapshot.matches('enabled')               // Button is usable
button.snapshot.matches({ enabled: 'active' })   // Currently applied to selection
button.snapshot.matches({ enabled: 'inactive' }) // Not applied to selection
button.snapshot.matches({ disabled: 'active' })  // Applied but can't be toggled

// Trigger actions via send()
button.send({ type: 'toggle' })
```

---

## 3. useDecoratorButton

For toggle-style formatting: bold, italic, underline, strikethrough, code.

```tsx
import { useDecoratorButton } from '@portabletext/toolbar'

function BoldButton({ schemaType }) {
  const button = useDecoratorButton({ schemaType })

  return (
    <button
      disabled={button.snapshot.matches('disabled')}
      aria-pressed={
        button.snapshot.matches({ enabled: 'active' }) ||
        button.snapshot.matches({ disabled: 'active' })
      }
      onClick={() => button.send({ type: 'toggle' })}
    >
      <BoldIcon />
    </button>
  )
}
```

---

## 4. useAnnotationButton

For marks with data: links, comments. Includes **dialog lifecycle** for collecting annotation values.

```tsx
import { useAnnotationButton } from '@portabletext/toolbar'

function LinkButton({ schemaType }) {
  const button = useAnnotationButton({ schemaType })

  return (
    <>
      {button.snapshot.matches({ enabled: 'active' }) ? (
        <button onClick={() => button.send({ type: 'remove' })}>
          Remove Link
        </button>
      ) : (
        <button
          disabled={button.snapshot.matches('disabled')}
          onClick={() => button.send({ type: 'open dialog' })}
        >
          Add Link
        </button>
      )}

      {button.snapshot.matches({ enabled: { inactive: 'showing dialog' } }) && (
        <LinkDialog
          onSubmit={(href) => {
            button.send({
              type: 'add',
              annotation: { value: { href } },
            })
          }}
          onClose={() => button.send({ type: 'close dialog' })}
        />
      )}
    </>
  )
}
```

**Dialog lifecycle events:**
- `'open dialog'` — Opens the dialog (selection is preserved)
- `'add'` — Adds the annotation with provided value and closes dialog
- `'remove'` — Removes the annotation from selection
- `'close dialog'` — Closes without adding

---

## 5. useStyleSelector

For block-level style switching: paragraph, headings, blockquote.

```tsx
import { useStyleSelector } from '@portabletext/toolbar'

function StyleDropdown({ schemaTypes }) {
  const selector = useStyleSelector({ schemaTypes })

  return (
    <select
      disabled={selector.snapshot.matches('disabled')}
      value={selector.snapshot.context.activeStyle ?? 'normal'}
      onChange={(e) =>
        selector.send({ type: 'toggle', style: e.target.value })
      }
    >
      {schemaTypes.map((style) => (
        <option key={style.name} value={style.name}>
          {style.title ?? style.name}
        </option>
      ))}
    </select>
  )
}
```

---

## 6. useListButton

For toggling list types: bullet, numbered.

```tsx
import { useListButton } from '@portabletext/toolbar'

function BulletListButton({ schemaType }) {
  const button = useListButton({ schemaType })

  return (
    <button
      disabled={button.snapshot.matches('disabled')}
      aria-pressed={button.snapshot.matches({ enabled: 'active' })}
      onClick={() => button.send({ type: 'toggle' })}
    >
      <ListIcon />
    </button>
  )
}
```

---

## 7. useInlineObjectButton

For inserting inline objects: mentions, variables, emoji tokens.

```tsx
import { useInlineObjectButton } from '@portabletext/toolbar'

function MentionButton({ schemaType }) {
  const button = useInlineObjectButton({ schemaType })

  return (
    <>
      <button
        disabled={button.snapshot.matches('disabled')}
        onClick={() => button.send({ type: 'open dialog' })}
      >
        @ Mention
      </button>

      {button.snapshot.matches({ enabled: { inactive: 'showing dialog' } }) && (
        <UserPicker
          onSelect={(user) => {
            button.send({
              type: 'insert',
              value: { userId: user.id, name: user.name },
            })
          }}
          onClose={() => button.send({ type: 'close dialog' })}
        />
      )}
    </>
  )
}
```

---

## 8. useBlockObjectButton

For inserting block-level objects: images, code blocks, dividers.

```tsx
import { useBlockObjectButton } from '@portabletext/toolbar'

function ImageButton({ schemaType }) {
  const button = useBlockObjectButton({ schemaType })

  return (
    <>
      <button
        disabled={button.snapshot.matches('disabled')}
        onClick={() => button.send({ type: 'open dialog' })}
      >
        Insert Image
      </button>

      {button.snapshot.matches({ enabled: { inactive: 'showing dialog' } }) && (
        <ImageUploadDialog
          onUpload={(imageData) => {
            button.send({
              type: 'insert',
              value: { src: imageData.url, alt: imageData.alt },
              placement: 'auto',
            })
          }}
          onClose={() => button.send({ type: 'close dialog' })}
        />
      )}
    </>
  )
}
```

---

## 9. useToolbarSchema

Extends the base schema with toolbar-specific metadata: icons, keyboard shortcuts, titles.

```tsx
import { useToolbarSchema } from '@portabletext/toolbar'

function Toolbar() {
  const schema = useToolbarSchema({
    extendDecorator: (decorator) => ({
      ...decorator,
      icon: {
        strong: BoldIcon,
        em: ItalicIcon,
        code: CodeIcon,
      }[decorator.name],
      title: {
        strong: 'Bold',
        em: 'Italic',
        code: 'Code',
      }[decorator.name],
    }),
    extendAnnotation: (annotation) => ({
      ...annotation,
      icon: annotation.name === 'link' ? LinkIcon : undefined,
      title: annotation.name === 'link' ? 'Link' : annotation.name,
    }),
    extendStyle: (style) => ({
      ...style,
      title: {
        normal: 'Paragraph',
        h1: 'Heading 1',
        h2: 'Heading 2',
        blockquote: 'Quote',
      }[style.name],
    }),
  })

  return (
    <div role="toolbar">
      {schema.decorators.map((d) => (
        <DecoratorButton key={d.name} schemaType={d} />
      ))}
      <StyleDropdown schemaTypes={schema.styles} />
      {schema.annotations.map((a) => (
        <AnnotationButton key={a.name} schemaType={a} />
      ))}
    </div>
  )
}
```

---

## 10. Building a Complete Toolbar

```tsx
function EditorToolbar() {
  const schema = useToolbarSchema({
    extendDecorator: (d) => ({ ...d }),
    extendAnnotation: (a) => ({ ...a }),
    extendStyle: (s) => ({ ...s }),
  })

  return (
    <div role="toolbar" aria-label="Formatting">
      <StyleSelect schemaTypes={schema.styles} />
      <Separator />
      {schema.decorators.map((d) => (
        <DecoratorBtn key={d.name} schemaType={d} />
      ))}
      <Separator />
      {schema.annotations.map((a) => (
        <AnnotationBtn key={a.name} schemaType={a} />
      ))}
      <Separator />
      {schema.lists.map((l) => (
        <ListBtn key={l.name} schemaType={l} />
      ))}
      <Separator />
      {schema.blockObjects.map((b) => (
        <BlockObjectBtn key={b.name} schemaType={b} />
      ))}
    </div>
  )
}
```

---

## 11. Canvas Toolbar Patterns

### Floating Selection Toolbar

```tsx
function FloatingToolbar() {
  const isExpanded = useEditorSelector(editor, selectors.isSelectionExpanded)

  if (!isExpanded) return null

  return (
    <Popover anchor={getSelectionRect()} placement="top">
      <div role="toolbar">
        <BlockStylesButtonGroup />
        <LinkAnnotationButtonGroup />
        <DecoratorButtonGroup />
      </div>
    </Popover>
  )
}
```

### Slash Command Menu

```tsx
const slashCommand = defineBehavior({
  on: 'insert.text',
  guard: ({ event, snapshot }) => {
    if (event.text !== '/') return false
    const textBefore = selectors.getBlockTextBefore(snapshot)
    return textBefore === '' || textBefore.endsWith(' ')
      ? {}
      : false
  },
  actions: [
    () => [
      forward({ type: 'insert.text', text: '/' }),
      effect(() => openCommandMenu()),
    ],
  ],
})
```

---

## 12. Keyboard Shortcuts via Behaviors

```ts
const keyboardShortcuts = defineBehavior({
  on: 'key.down',
  guard: ({ event }) => {
    const { metaKey, ctrlKey, key } = event.originEvent
    const mod = metaKey || ctrlKey

    if (mod && key === 'b') return { action: 'bold' }
    if (mod && key === 'i') return { action: 'italic' }
    if (mod && key === 'k') return { action: 'link' }
    return false
  },
  actions: [
    (_, { action }) => {
      switch (action) {
        case 'bold':
          return [raise({ type: 'decorator.toggle', decorator: 'strong' })]
        case 'italic':
          return [raise({ type: 'decorator.toggle', decorator: 'em' })]
        case 'link':
          return [effect(() => { /* open link dialog */ })]
        default:
          return []
      }
    },
  ],
})
```

---

## 13. Dynamic Schema-Driven Toolbar

```tsx
function DynamicToolbar() {
  const schema = useToolbarSchema({
    extendDecorator: (d) => ({ ...d }),
    extendAnnotation: (a) => ({ ...a }),
    extendStyle: (s) => ({ ...s }),
  })

  return (
    <div role="toolbar">
      {schema.styles.length > 1 && <StyleSelect schemaTypes={schema.styles} />}
      {schema.decorators.map((d) => <DecoratorBtn key={d.name} schemaType={d} />)}
      {schema.annotations.map((a) => <AnnotationBtn key={a.name} schemaType={a} />)}
      {schema.lists.map((l) => <ListBtn key={l.name} schemaType={l} />)}
      {schema.inlineObjects.map((io) => <InlineObjectBtn key={io.name} schemaType={io} />)}
      {schema.blockObjects.map((bo) => <BlockObjectBtn key={bo.name} schemaType={bo} />)}
    </div>
  )
}
```
