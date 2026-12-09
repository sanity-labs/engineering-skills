# Custom Blocks and Marks

How to define and render custom block objects, decorators, annotations, inline objects, styles, and lists in the Portable Text Editor.

## Table of Contents

- [Custom Block Objects](#custom-block-objects)
- [Decorators](#decorators)
- [Annotations](#annotations)
- [Inline Objects](#inline-objects)
- [Styles](#styles)
- [Lists](#lists)
- [Canvas Patterns](#canvas-patterns)

---

## Custom Block Objects

Block objects are non-text blocks embedded in the editor — images, code blocks, video embeds, callouts, dividers, etc.

### Schema Definition

```ts
import { defineSchema } from '@portabletext/editor'

const schema = defineSchema({
  blockObjects: [
    {
      name: 'image',
      fields: [
        { name: 'src', type: 'string' },
        { name: 'alt', type: 'string' },
        { name: 'caption', type: 'string' },
      ],
    },
    {
      name: 'codeBlock',
      fields: [
        { name: 'code', type: 'string' },
        { name: 'language', type: 'string' },
        { name: 'filename', type: 'string' },
      ],
    },
    {
      name: 'callout',
      fields: [
        { name: 'tone', type: 'string' },   // 'info' | 'warning' | 'error' | 'success'
        { name: 'body', type: 'string' },
      ],
    },
  ],
  // ...other schema options
})
```

### BlockRenderProps

Every custom block render function receives `BlockRenderProps`:

```ts
interface BlockRenderProps {
  children: ReactElement                            // Rendered children (for text blocks)
  editorElementRef: RefObject<HTMLElement | null>   // MUST attach to root element
  focused: boolean                                  // Editor has focus
  selected: boolean                                 // This block is selected
  level?: number                                    // Nesting level (lists)
  listItem?: string                                 // List item type
  path: BlockPath                                   // Path to this block
  style?: string                                    // Style name (text blocks)
  schemaType: BlockObjectSchemaType                 // Schema type info
  value: PortableTextBlock                          // The block data
}
```

> **Critical**: Always attach `editorElementRef` to the root DOM element. Without it, selection, drag-and-drop, and focus tracking break.

### Rendering Block Objects

Pass `renderBlock` to `PortableTextEditable`. Route on `value._type`:

```tsx
function RenderBlock(props: BlockRenderProps) {
  const { value, children, editorElementRef, selected, focused } = props

  if (value._type === 'image') {
    return (
      <figure
        ref={editorElementRef}
        style={{
          border: selected ? '2px solid #3b82f6' : '1px solid #e5e7eb',
          borderRadius: 8,
          padding: 8,
        }}
      >
        <img src={value.src} alt={value.alt} style={{ maxWidth: '100%' }} />
        {value.caption && <figcaption>{value.caption}</figcaption>}
      </figure>
    )
  }

  if (value._type === 'codeBlock') {
    return (
      <div ref={editorElementRef} style={{ position: 'relative' }}>
        {value.filename && (
          <div style={{ fontSize: 12, color: '#6b7280' }}>{value.filename}</div>
        )}
        <pre style={{ backgroundColor: '#1e1e1e', color: '#d4d4d4', padding: 16 }}>
          <code className={`language-${value.language}`}>{value.code}</code>
        </pre>
      </div>
    )
  }

  // Default: text blocks render their children
  return <div ref={editorElementRef}>{children}</div>
}
```

### Inserting Block Objects Programmatically

```tsx
const editor = useEditor()

editor.send({
  type: 'insert.block object',
  blockObject: {
    name: 'image',
    value: { src: '/photo.jpg', alt: 'A photo' },
  },
  placement: 'auto',  // 'auto' | 'before' | 'after'
})
```

---

## Decorators

Decorators are inline text marks without data — bold, italic, code, highlight, etc.

### Schema Definition

```ts
const schema = defineSchema({
  decorators: [
    { name: 'strong' },
    { name: 'em' },
    { name: 'underline' },
    { name: 'strike-through' },
    { name: 'code' },
    { name: 'highlight' },
  ],
  // ...
})
```

### Rendering Decorators

```tsx
function RenderDecorator(props: BlockDecoratorRenderProps) {
  const { value, children, editorElementRef } = props

  switch (value) {
    case 'strong':
      return <strong ref={editorElementRef}>{children}</strong>
    case 'em':
      return <em ref={editorElementRef}>{children}</em>
    case 'code':
      return (
        <code
          ref={editorElementRef}
          style={{ backgroundColor: '#f3f4f6', padding: '2px 4px', borderRadius: 3 }}
        >
          {children}
        </code>
      )
    case 'highlight':
      return (
        <mark ref={editorElementRef} style={{ backgroundColor: '#fef08a' }}>
          {children}
        </mark>
      )
    default:
      return <span ref={editorElementRef}>{children}</span>
  }
}
```

---

## Annotations

Annotations are span-level marks **with data** — links, comments, footnotes, etc.

### Schema Definition

```ts
const schema = defineSchema({
  annotations: [
    {
      name: 'link',
      fields: [
        { name: 'href', type: 'string' },
        { name: 'blank', type: 'boolean' },
      ],
    },
    {
      name: 'comment',
      fields: [
        { name: 'text', type: 'string' },
        { name: 'author', type: 'string' },
      ],
    },
  ],
  // ...
})
```

### Rendering Annotations

```tsx
function RenderAnnotation(props: BlockAnnotationRenderProps) {
  const { value, children, schemaType, editorElementRef, selected } = props

  if (schemaType.name === 'link') {
    return (
      <a
        ref={editorElementRef}
        href={value.href as string}
        target={value.blank ? '_blank' : undefined}
        style={{ color: '#2563eb', textDecoration: 'underline' }}
      >
        {children}
      </a>
    )
  }

  if (schemaType.name === 'comment') {
    return (
      <span
        ref={editorElementRef}
        style={{
          backgroundColor: selected ? '#fef3c7' : '#fef9c3',
          borderBottom: '2px solid #f59e0b',
        }}
        title={`${value.author}: ${value.text}`}
      >
        {children}
      </span>
    )
  }

  return <span ref={editorElementRef}>{children}</span>
}
```

---

## Inline Objects

Inline objects are non-text elements embedded within a text span — mentions, variables, emoji, formulas.

### Schema Definition

```ts
const schema = defineSchema({
  inlineObjects: [
    {
      name: 'mention',
      fields: [
        { name: 'userId', type: 'string' },
        { name: 'name', type: 'string' },
      ],
    },
    {
      name: 'variable',
      fields: [
        { name: 'key', type: 'string' },
      ],
    },
  ],
  // ...
})
```

### Rendering Inline Objects

```tsx
function RenderChild(props: BlockChildRenderProps) {
  const { value, schemaType, children, editorElementRef, selected } = props

  if (schemaType.name === 'mention') {
    return (
      <span
        ref={editorElementRef}
        style={{
          backgroundColor: selected ? '#dbeafe' : '#eff6ff',
          borderRadius: 4,
          padding: '0 4px',
          color: '#1d4ed8',
        }}
      >
        @{value.name}
      </span>
    )
  }

  if (schemaType.name === 'variable') {
    return (
      <span
        ref={editorElementRef}
        style={{ fontFamily: 'monospace', backgroundColor: '#f3f4f6', padding: '1px 4px' }}
      >
        {`{{${value.key}}}`}
      </span>
    )
  }

  return <span ref={editorElementRef}>{children}</span>
}
```

---

## Styles

Styles are block-level text formatting — headings, blockquotes, etc.

```tsx
function RenderStyle(props: BlockStyleRenderProps) {
  const { value, children, editorElementRef } = props

  switch (value) {
    case 'h1': return <h1 ref={editorElementRef}>{children}</h1>
    case 'h2': return <h2 ref={editorElementRef}>{children}</h2>
    case 'h3': return <h3 ref={editorElementRef}>{children}</h3>
    case 'blockquote':
      return <blockquote ref={editorElementRef}>{children}</blockquote>
    default:
      return <p ref={editorElementRef}>{children}</p>
  }
}
```

---

## Lists

```ts
const schema = defineSchema({
  lists: [
    { name: 'bullet' },
    { name: 'number' },
  ],
  // ...
})
```

---

## Canvas Patterns

Real-world patterns from Sanity's Canvas editor built on PTE.

### Canvas Block Types

| Block Type | Description |
|---|---|
| `canvasDivider` | Horizontal rule separator |
| `canvasImage` | Image with upload progress |
| `canvasCodeBlock` | **Nested PTE** code editor |
| `canvasUrlBlock` | Rich URL preview (fetched via AI) |
| `canvasAiTask` | AI instruction/rewrite block |
| `canvasFile` | File attachment |
| `canvasGlobalRef` | Cross-project document reference |
| `canvasPlaceholderBlock` | Empty placeholder |

### Overlapping Annotations via `execute`

PTE normally prevents overlapping annotations. Canvas bypasses this for comments using `execute` instead of `raise`:

```ts
import { defineBehavior, execute } from '@portabletext/editor/behaviors'

const allowOverlappingComments = defineBehavior({
  on: 'annotation.add',
  guard: ({ event }) => event.annotation.name === 'comment',
  actions: [({ event }) => [execute(event)]],  // bypasses annotation guards
})
```

### Range Decorations for Visual Overlays

Canvas uses range decorations (not annotations) for visual-only overlays like comment highlights:

```tsx
<PortableTextEditable
  rangeDecorations={[
    {
      component: ({ children }) => (
        <span style={{ backgroundColor: '#fef9c3' }}>{children}</span>
      ),
      selection: commentSelection,
      onMoved: ({ newSelection }) => updateHighlight(newSelection),
    },
  ]}
/>
```
