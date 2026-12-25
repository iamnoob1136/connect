# Connect release-readiness checklist

## Product contract
- [x] Local-first diagram editor; no AI provider key or embedded AI dependency.
- [x] ChatGPT-authored Connect JSON remains the import/export contract.
- [x] Media blobs remain in browser IndexedDB; portable exports embed media assets.
- [x] Existing graph editing and diagram layout remain in the product.

## Accessibility and interaction
- [x] Keyboard skip link to the canvas.
- [x] Save feedback announced through a polite live region.
- [x] Named workspace navigation, canvas toolbar and graph canvas.
- [x] Quick-actions dialog has an accessible label.
- [x] Visible keyboard focus styling.
- [x] Reduced-motion preference respected.
- [x] Small-screen toolbar and header adaptations.
- [ ] Complete keyboard-only walkthrough with assistive technology.
- [ ] Verify colour contrast in both themes with an automated checker.
- [ ] Verify touch targets and graph navigation on real mobile devices.

## Reliability and performance
- [x] Debounced local autosave.
- [x] Last-known-good local workspace backup and recovery attempt.
- [x] Offscreen media preview deferral and reduced video preloading.
- [x] Non-destructive branch collapsing.
- [ ] Automated import/export round-trip tests.
- [ ] Media import validation and orphaned IndexedDB cleanup.
- [ ] Benchmarks at 25, 100, 500 and 1,000 nodes on representative devices.
- [ ] Browser storage quota and private-browsing recovery tests.

## Release gates still required
- [ ] Confirm the latest GitHub Actions production build.
- [ ] Complete dependency vulnerability audit and remediation.
- [ ] Add automated unit/integration tests for graph editing and persistence.
- [ ] Manually verify import, edit, autosave, reload, export and re-import.
- [ ] Verify Vercel deployment and smoke-test the deployed application.
- [ ] Review browser console for errors and check mobile/desktop layouts.

## Release policy
A successful TypeScript/Vite build is necessary but not sufficient for release. Do not describe Connect as fully release-ready until the unchecked release gates above have been completed and documented.
