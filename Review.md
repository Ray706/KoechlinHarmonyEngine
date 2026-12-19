# Koechlin Harmony Engine — Professional Project Review

## Review scope and date

This review covers the current `/workspace` implementation after the Phase 78–84 remediation pass on 2026-08-12. It includes the static HTML/CSS/ES-module application, persistence layer, piano-roll interaction stack, audio engine, sample editor, notation/export paths, and the task ledger.

## Executive summary

The project is a substantial browser-based composition workstation with a strong feature surface: a multi-layer piano roll, discrete-tick scheduling, reusable collections, physical-model percussion, AudioWorklet voices, sample DSP, wavetable editing, spatial routing, macro editing, and multiple export formats.

The most important progress in this pass is persistence correctness and audio safety:

- IndexedDB is now the durable project/autosave store, with a two-second debounce and localStorage compatibility fallback.
- Reusable collections, samples, and wavetables are no longer deleted when starting a new composition.
- Collection deletion removes placed instances and confirms destructive actions.
- Sample editing now has pinch/wheel zoom, an overview strip, trim selection highlighting, touch-sized controls, keyboard shortcuts, and a playback cursor.
- Modeled instruments use guarded numeric frequencies, finite AudioWorklet parameters, tracked/released partial voices, polyphony caps, and offline modeled rendering.
- The task ledger now distinguishes completed work, remaining implementation, and dependency-blocked collaboration features.

The project is not yet production-ready in the strict QA sense. The primary risks are the size of `main.js`, lack of automated browser/audio regression tests, incomplete parity for some offline/export paths, weak schema validation, and several large roadmap items that require a defined collaboration or notation specification.

## Current architecture assessment

### Strengths

- `ProjectCoordinator`, `SessionController`, `PianoRollRenderer`, `PianoRollInteraction`, `AssetManager`, `ProjectManager`, and `IndexedDBService` establish meaningful boundaries around orchestration, rendering, input, assets, persistence, and session behavior.
- The three-canvas piano-roll split (`canvas-bg`, `canvas-data`, and overlay/input layers) is a sound basis for further dirty-region optimization.
- Discrete tick scheduling is used in the transport path, playback buffer, collection serialization, and most note mutations.
- AudioWorklet initialization is explicitly gated, and Tone.js fallbacks remain available when a worklet cannot load.
- Additive/physical voices now have an explicit lifecycle instead of spawning unmanaged oscillators.
- The sample editor uses worker-backed DSP and non-destructive undo/redo.
- Scala parsing supports comments, descriptions, ratios, cents, count validation, and clear error feedback.
- Destructive data actions are visible and require confirmation; the new master clear requires typing `DELETE`.

### Structural risks

- `main.js` remains a very large module containing bootstrapping, state, event registration, rendering adapters, import/export, library views, sample editing, spatial UI, and domain commands. It is the largest maintainability and regression risk.
- Initialization is still partly order-dependent: the module creates UI objects, applies persisted state, then asynchronously merges IndexedDB collections. A future bootstrap coordinator should make dependencies and hydration phases explicit.
- State persistence is dual-path by design: IndexedDB is durable, but localStorage still stores a complete binary copy. Without a version/timestamp arbitration rule, a stale compatibility copy can mask a newer DB copy.
- The database API accepts both object records and `(name, data)` forms, which is convenient but increases ambiguity around record identity. A typed record contract would be safer.
- The app has no committed unit, integration, browser, AudioWorklet, or export regression test suite. Static syntax validation catches parse errors only.

## Findings

### High priority

1. Persistence validation and conflict arbitration are incomplete.

   The DB layer now catches transaction failures and exposes storage estimates, but payload validation is not centralized. Startup only prefers IndexedDB autosave when the local compatibility copy is absent. A stale local copy can therefore win over a newer compatible copy. Add a persisted schema version and monotonic `savedAt` value, validate records before writes, and choose the newest valid snapshot.

2. Offline/live audio parity is improved but not proven.

   `renderOffline` now follows selected modeled instruments and SATB routing, but there is no automated A/B render comparison. Sample instruments and arbitrary WAMs still require explicit offline behavior, and cross-chunk rendering can introduce boundary differences. Add deterministic fixture renders and compare duration, peak, RMS, and a bounded waveform error.

3. `main.js` is a change-risk hotspot.

   The file is over ten thousand lines and mixes domain, presentation, and lifecycle concerns. This makes the remaining context-menu, ABC, collaboration, and persistence work expensive to verify. Extract feature modules behind stable interfaces before adding more large features.

4. Destructive clears have no undo window.

   Specific clear operations and the master clear are intentionally destructive. The task ledger still lists a five-second undo window as open. A snapshot-based restore for in-memory state and IndexedDB records should be added before more bulk-clear functionality is introduced.

### Medium priority

5. IndexedDB capacity warnings are not surfaced.

   `navigator.storage.estimate()` is available through the service, but the UI does not warn before large sample/wavetable writes. Add a threshold warning and show used/quota values near the library controls.

6. The remaining tick migration is incomplete.

   Playback and many mutations use integer ticks, but some legacy UI, arrangement, ABC, MIDI, and export calculations still use floating `step` values. This is a precision risk at extreme zoom and for round-trip exports. Make ticks canonical and derive display steps only at the boundary.

7. ABC export is still a basic exporter.

   Multi-track voice scaffolding exists, but headers and note encoding are simplified. Current gaps include robust bar construction, tuplets, repeats, lyrics, ornaments, chord symbols, validation, preview, and ABC import. These should be implemented against a declared ABC feature subset with fixtures.

8. Sample editor zoom is view-only.

   The overview and pinch/wheel zoom improve navigation, but the trim handles remain normalized to the full buffer and the overview is not itself draggable. A follow-up should allow dragging the viewport window and display exact time/sample coordinates.

9. Modeled timbre tables are heuristic.

   Frequency safety, lifecycle, velocity mapping, and physical model scaffolding are implemented. Partial amplitudes and decays have not been calibrated against measured bell, bowl, drum, or cymbal responses, and manual listening has not been recorded as a repeatable acceptance test.

### Low priority

10. CSS still contains hard-coded colors and duplicated overrides.

    The variable system is useful, but many inline styles and repeated `!important` rules remain. Consolidating theme tokens would reduce visual drift and simplify alternate themes.

11. Accessibility needs a dedicated pass.

    Several dynamic canvas interactions are difficult to use without a pointer, and some generated library controls rely on title text rather than robust accessible names. Add keyboard focus states, ARIA labels for dynamic controls, and non-canvas fallbacks for core note/library actions.

12. Collaboration roadmap is underspecified.

    CRDT, presence avatars, and collaborative wavetable editing are correctly left unimplemented after cloud storage removal. They need a transport, identity model, conflict policy, authorization boundary, and persistence design before coding should resume.

13. Custom WAM loading is a supply-chain boundary.

    The plugin registry accepts remote JavaScript/AudioWorklet URLs. That is powerful, but it means arbitrary third-party code can execute in the audio context and receive project-triggered parameters. Add URL allowlisting or an explicit trust/confirmation flow, surface the origin in the UI, and document the privacy/security implications.

## Verification performed

- `node --check` passed for every JavaScript file in the project.
- `git diff --check` could not be run because `/workspace` is not a Git worktree; no repository metadata is present.
- Static searches verified IndexedDB method wiring, autosave hydration, sample-editor overlays, AudioWorklet parameter paths, and task references.
- The current changes were reviewed for transaction failure handling, destructive-action confirmation, and missing DOM guards.
- A headless preview rendered the page and confirmed the shortened title; direct WebSim host-frame access was hardened after the preview surfaced unavailable-host errors. A host-frame acceptance run is still required.
- A full browser/audio acceptance suite was not available in the repository, so real-time audio quality, IndexedDB quota behavior, Safari memory pressure, and WAM interoperability remain unverified.

## Enhancement opportunities

The following opportunities are intentionally converted into concrete tasks in `Tasks.md` under Phase 85:

- Add persisted schema/version/timestamp arbitration and record validation.
- Add storage/quota telemetry and user-facing warnings.
- Add a five-second undo/restore flow for bulk clears.
- Complete the integer-tick boundary audit.
- Build deterministic live-vs-offline audio regression fixtures.
- Define and implement an ABC export/import feature subset with preview and validation.
- Extract bootstrap, persistence hydration, export, and sample-editor modules from `main.js`.
- Improve sample-editor viewport navigation and exact coordinate readouts.
- Calibrate physical-model partial tables and add repeatable listening fixtures.
- Add accessibility and CSS-token cleanup passes.
- Add a trust/allowlist flow for remote WAM modules.
- Define a collaboration architecture before implementing CRDT/presence features.

## Recommended sequencing

1. Persistence schema validation/arbitration and clear undo.
2. Audio/export regression fixtures, then finish tick canonicalization.
3. Extract high-churn modules from `main.js`.
4. Finish ABC subset and sample-editor precision improvements.
5. Accessibility/CSS cleanup.
6. Collaboration design review followed by implementation only after transport and identity decisions are supplied.
