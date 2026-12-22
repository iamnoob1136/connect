# Connect

**Connect** is an AI-first visual knowledge workspace. Turn a topic, question, or pasted notes into an editable knowledge graph, then arrange and refine it on the canvas.

## Current capabilities

- Topic / notes → structured knowledge graph using the OpenAI Responses API
- Server-side AI endpoint (`api/generate.ts`); API credentials never belong in browser code
- Automatic graph layout using ELK.js
- Editable concept titles, categories, and study notes
- Add, delete, and connect concepts on the canvas
- Import and export versioned JSON diagrams
- Responsive canvas and command studio

## Deploying on Vercel

1. Import this repository into Vercel with the Vite preset.
2. In **Project → Settings → Environment Variables**, add:
   - `OPENAI_API_KEY`: your OpenAI API key (required)
   - `OPENAI_MODEL`: optional; defaults to `gpt-4o-mini`
3. Apply the variable to Production (and Preview if needed), then redeploy.

The API key is read only by the serverless function. Never add it to a `VITE_*` variable, frontend code, or a committed file.

OpenAI API usage is billed separately from a ChatGPT subscription. Review API billing and usage limits before enabling generation.

## Development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

The Vite frontend runs locally. The `/api/generate` endpoint is a Vercel serverless function; local API development requires the Vercel CLI and the same environment variable.

Build with `npm run build`.

## Architecture

- `src/App.tsx`: canvas, command studio, graph generation UI, inspector, import/export
- `src/index.css`: application and graph styling
- `api/generate.ts`: server-side AI generation and graph validation

## Security

Provider credentials must only be used server-side. Never put secrets in frontend environment variables or commit them to this repository.

## License

Not yet licensed. All rights reserved by default until a license is added.