# Connect product requirements

## Product definition
Connect is a local-first visual knowledge graph and flowchart editor. ChatGPT (or another authoring workflow) generates a versioned Connect-compatible JSON document; Connect imports, renders, edits, arranges and exports it. Connect itself does not call an AI provider and must not require an API key.

## Primary user journey
1. Obtain a Connect-compatible JSON diagram.
2. Import it by file picker or drag and drop.
3. Explore the graph and locate concepts.
4. Edit labels, categories, notes, relationships and media.
5. Arrange the graph and focus on relevant branches.
6. Export a portable JSON backup, including attached media.

## Product invariants
- JSON import/export compatibility is a core contract.
- Existing user diagrams must not be silently discarded during upgrades or refactors.
- Media metadata and media blobs must remain associated.
- Local persistence must clearly communicate its browser/device scope.
- The app must remain useful without an account, server or API key.
- UI improvements must not change the product into an AI chat application.

## Reliability requirements
- Validate imported data before replacing the current workspace.
- Surface malformed files and storage failures with actionable messages.
- Avoid destructive operations without clear user intent.
- Preserve export as a recovery path.
- Test round trips: import -> edit -> export -> re-import.
- Treat large diagrams and media as expected workloads, not edge cases.

## Quality gates
- TypeScript and production build pass.
- Core graph editing and import/export flows are tested.
- Both themes are checked.
- Keyboard and reduced-motion behavior are checked.
- Dense diagrams are checked for usability and responsiveness.
- Dependency vulnerabilities are reviewed and resolved deliberately, without blindly applying breaking upgrades.
