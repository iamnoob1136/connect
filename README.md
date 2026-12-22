# Connect

**Connect** is a visual knowledge workspace for importing, editing, arranging, and exporting structured diagrams generated in ChatGPT.

## Workflow

1. Ask ChatGPT to create a Connect-compatible diagram JSON for a topic or set of notes.
2. Download the `.json` file from the chat.
3. Import it into Connect. The graph appears on the canvas and can be edited.
4. Rearrange concepts, add connections, and export the updated diagram.

Connect does not call an AI provider and does not require an API key. Diagram generation happens in the ChatGPT conversation; Connect is the renderer and editor.

## Current capabilities

- Versioned JSON import/export
- Interactive React Flow canvas with custom knowledge nodes
- Automatic graph layout using ELK.js
- Editable concept titles, categories, and study notes
- Add, delete, and connect concepts
- Responsive canvas and import workflow

## Development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Build with `npm run build`.

## Diagram JSON format

A diagram uses `schemaVersion: "1.0"`, `title`, `diagramType`, `graph.nodes`, `graph.edges`, and `layout`. Each node has an `id`, `type: "knowledge"`, `position`, and `data` containing `label`, `details`, and `category`. Each edge references node IDs with `source` and `target`.

## Architecture

- `src/App.tsx`: canvas, JSON import/export, graph editing and layout
- `src/index.css`: application and graph styling

## Security

No AI-provider credentials are stored or required by this application.

## License

Not yet licensed. All rights reserved by default until a license is added.