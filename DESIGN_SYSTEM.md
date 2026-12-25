# Connect design system

This document is the product-level source of truth for interface decisions. Prefer a coherent system over one-off styling.

## Product character
Connect is a calm, precise visual thinking workspace. It should feel purposeful and crafted: editorial clarity around the canvas, with the canvas itself remaining the primary work surface.

## Core principles
1. **Canvas first:** the graph is the product. Navigation and controls support it rather than compete with it.
2. **Progressive disclosure:** show essential actions first; reveal advanced actions in context.
3. **Direct manipulation:** edit concepts where they live. Avoid unnecessary inspector dialogs and mode switches.
4. **Predictability:** the same action, control, spacing and visual treatment should behave consistently.
5. **Low visual noise:** use borders, surfaces and colour sparingly. Do not put every control inside a card.
6. **Visible system status:** clearly communicate saving, import/export, errors and recovery.
7. **User control:** destructive actions need clear affordances; important work must be exportable and recoverable.
8. **Accessible by default:** keyboard access, visible focus, adequate contrast, reduced motion and meaningful labels.

## Layout rules
- Keep the canvas visually dominant.
- Keep global actions in stable locations.
- Put node-specific actions next to the selected node.
- Avoid persistent side panels unless they provide clear value.
- Preserve a clear hierarchy between app navigation, diagram title, canvas actions and graph content.
- On narrow screens, prioritize essential graph navigation and editing over decorative chrome.

## Visual rules
- Use a consistent spacing scale and type scale.
- Use colour to encode meaning, not decoration.
- Keep node category, title, details and media visually distinct.
- Use motion to communicate state changes; respect prefers-reduced-motion.
- Avoid excessive shadows, nested containers, gradients and pill-shaped controls.

## Interaction rules
- Every visible control must have a working action and an accessible name.
- Provide hover, focus, active, disabled and destructive states.
- Prefer undoable actions for graph editing.
- Never silently discard user content.
- Autosave status and failures must be understandable.
- Keep keyboard shortcuts discoverable and avoid conflicts with text inputs.

## Change acceptance
Before accepting a UI change:
- Check the default, selected, editing and collapsed node states.
- Check both light and dark themes.
- Check empty, small and dense graphs.
- Check keyboard-only operation and reduced-motion preferences.
- Confirm the change does not regress import, export, autosave or media handling.
