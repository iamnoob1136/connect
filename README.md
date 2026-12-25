# Connect

**Connect** is a visual knowledge workspace for importing, editing, arranging, and exporting structured diagrams generated in ChatGPT.

## Workflow

1. Ask ChatGPT to create a Connect-compatible diagram JSON for a topic or set of notes.
2. Download the `.json` file from the chat.
3. Import it by choosing the file or dropping it onto the canvas.
4. Edit concepts, attach reference photos and videos, arrange the graph, and export an updated JSON backup.

Connect does not call an AI provider and does not require an API key. Diagram generation happens in the ChatGPT conversation; Connect is the renderer and editor.

## Current capabilities

- Versioned JSON import/export with structural validation
- Interactive React Flow canvas with category-coloured knowledge nodes
- Automatic graph layout using ELK.js
- Editable concept titles, categories, and study notes
- Add, delete, and connect concepts
- Attach up to 20 photos and 4 videos to each concept
- Per-photo limit: 10 MB; per-video limit: 80 MB
- Media stored in browser IndexedDB and bundled into exported JSON
- Drag-and-drop JSON import onto the canvas
- Light and dark appearance modes
- Collapsible navigation and inline concept editing with contextual quick actions
- Command palette (`Ctrl/⌘ + K`) for actions and concept search
- Browser-local autosave and workspace restore (graph metadata in localStorage; media blobs in IndexedDB)
- Focus mode, responsive layout, and reduced-motion support

## Persistence and media

Diagrams and node metadata are automatically saved in the current browser's local storage; media files are kept separately in IndexedDB. This is device/browser-local, not cloud sync. Export JSON to create a portable backup: exported files embed attached media so they can be imported on another browser or device. Large videos can make JSON exports large.

## Development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
npm run build
```

## Diagram JSON format

A diagram uses `schemaVersion: "1.0"`, `title`, `diagramType`, `graph.nodes`, `graph.edges`, and `layout`. Each node has an `id`, `type: "knowledge"`, `position`, and `data` containing `label`, `details`, `category`, and optional `media` metadata. Exported diagrams may also contain a top-level `mediaAssets` array with base64 data URLs; this makes attachments portable.

## Architecture

- `src/App.tsx`: canvas, JSON import/export, graph editing, local autosave, command palette and media handling
- `src/index.css`: light/dark design system, responsive layout, node and media styling

## Security

Media stays in the current browser unless you explicitly export the diagram JSON. Exported JSON embeds attachments; treat it like any other file that may contain personal or sensitive information.

## License

Not yet licensed. All rights reserved by default until a license is added.