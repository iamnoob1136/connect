# Connect

**Connect** is a visual knowledge workspace for importing, editing, arranging, and exporting structured diagrams generated in ChatGPT.

## Workflow

1. Ask ChatGPT to create a Connect-compatible diagram JSON for a topic or set of notes.
2. Download the `.json` file from the chat.
3. Import it into Connect by choosing the file or dropping it onto the canvas.
4. Edit concepts, arrange the graph, and export an updated JSON backup.

Connect does not call an AI provider and does not require an API key. Diagram generation happens in the ChatGPT conversation; Connect is the renderer and editor.

## Current capabilities

- Versioned JSON import/export with structural validation
- Interactive React Flow canvas with custom category-coloured knowledge nodes
- Automatic graph layout using ELK.js
- Editable concept titles, categories, and study notes
- Add, delete, and connect concepts
- Drag-and-drop JSON import onto the canvas
- Light and dark appearance modes
- Collapsible navigation and concept inspector
- Command palette (`Ctrl/⌘ + K`) for actions and concept search
- Browser-local autosave and workspace restore
- Focus mode, responsive layout, and reduced-motion support

## Persistence

Diagrams are automatically saved in the current browser's local storage. This is device/browser-local, not cloud sync. Use Export JSON for a portable backup or to move a diagram to another device.

## Development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
npm run build
```

## Diagram JSON format

A diagram uses `schemaVersion: "1.0"`, `title`, `diagramType`, `graph.nodes`, `graph.edges`, and `layout`. Each node has an `id`, `type: "knowledge"`, `position`, and `data` containing `label`, `details`, and `category`. Each edge references node IDs with `source` and `target`.

## Architecture

- `src/App.tsx`: canvas, JSON import/export, graph editing, local autosave, command palette and layout
- `src/index.css`: light/dark design system, responsive layout, node styling and interactions

## Security

No AI-provider credentials are stored or required by this application.

## License

Not yet licensed. All rights reserved by default until a license is added.