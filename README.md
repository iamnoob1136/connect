# Connect

**Connect** is a command-driven visual knowledge workspace for creating, editing, importing, and exporting flowcharts and knowledge graphs.

## Current status — Stage 1 foundation

- React + TypeScript + Vite
- Interactive React Flow canvas
- Flowchart / knowledge graph mode selector
- Automatic / manual / hybrid layout mode metadata
- Add nodes and connect them
- Versioned JSON import/export with basic structural checks
- Responsive three-panel workspace

AI generation and GitHub automatic synchronization are planned for later stages. The command panel is currently a UI placeholder and does not yet generate diagrams.

## Development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Build with `npm run build`.

## Architecture

- `src/App.tsx`: initial editor experience
- `src/index.css`: workspace styling
- `schemas/`: versioned diagram schema (planned)
- `public/diagrams/`: published diagram collection (planned)

## Security

AI provider credentials and GitHub credentials must only be used server-side. Never put secrets in frontend environment variables or commit them to this repository.

## License

Not yet licensed. All rights reserved by default until a license is added.
