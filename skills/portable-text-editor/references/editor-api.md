# Editor API Reference — `@portabletext/editor`

> Core API surface for building rich text editors with Portable Text.
> Package version: v6.6.x | [GitHub](https://github.com/portabletext/editor)

## Table of Contents

1. [Installation & Setup](#1-installation--setup)
2. [EditorProvider](#2-editorprovider)
3. [EditorEventListener](#3-editoreventlistener)
4. [useEditor Hook](#4-useeditor-hook)
5. [Schema Definition](#5-schema-definition)
6. [Editor Events](#6-editor-events)
7. [Selectors](#7-selectors)
8. [Editable Component](#8-editable-component)

---

## 1. Installation & Setup

```bash
npm install @portabletext/editor
```

### Minimal Working Example

```tsx
import {
  EditorProvider,
  PortableTextEditable,
  defineSchema,
} from '@portabletext/editor'

const schemaDefinition = defineSchema({
  decorators: [{name: 'strong'}, {name: 'em'}],
  styles: [{name: 'normal'}, {name: 'h1'}],
  lists: [],
  annotations: [],
  inlineObjects: [],
  blockObjects: [],
})

function MyEditor() {
  return (
    <EditorProvider
      initialConfig={{
        schemaDefinition,
        initialValue: [],
      }}
    >
      <PortableTextEditable />
    </EditorProvider>
  )
}
```

### Advanced: Full-Featured Setup

```tsx
import {EditorProvider, PortableTextEditable, defineSchema} from '@portabletext/editor'
import {EditorEventListener} from '@portabletext/editor'
import {BehaviorPlugin} from '@portabletext/editor/plugins'

const schema = defineSchema({
  decorators: [{name: 'strong'}, {name: 'em'}, {name: 'code'}],
  annotations: [{name: 'link', fields: [{name: 'href', type: 'string'}]}],
  styles: [{name: 'normal'}, {name: 'h1'}, {name: 'h2'}, {name: 'blockquote'}],
  lists: [{name: 'bullet'}, {name: 'number'}],
  inlineObjects: [{name: 'mention', fields: [{name: 'userId', type: 'string'}]}],
  blockObjects: [{name: 'image', fields: [{name: 'src', type: 'string'}]}],
})

function FullEditor({value, onChange}) {
  return (
    <EditorProvider
      initialConfig={{
        schemaDefinition: schema,
        initialValue: value,
        readOnly: false,
      }}
    >
      <EditorEventListener
        on="mutation"
        handler={(event) => onChange(event.value)}
      />
      <BehaviorPlugin behaviors={[/* custom behaviors */]} />
      <Toolbar />
      <PortableTextEditable
        renderBlock={(props) => <CustomBlock {...props} />}
        renderDecorator={(props) => <CustomDecorator {...props} />}
        renderPlaceholder={() => <span>Start writing…</span>}
      />
    </EditorProvider>
  )
}
```
