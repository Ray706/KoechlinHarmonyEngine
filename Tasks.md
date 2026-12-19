---
# Koechlin Harmony Engine - Comprehensive Task List

This document outlines all current and upcoming tasks for the Koechlin Harmony Engine.

**Status update (2026-08-12):** Phases 78–80.5 and the actionable Phase 84 audio hardening items were reconciled against the implementation. Remaining unchecked items are either genuine follow-up work, lack a required example/specification, or are explicitly blocked by the Phase 77 removal of cloud collaboration. Review-derived remediation tasks are tracked in Phase 85.

---

## Phase 77: Remove WebSim Database Storage (Cloud Library)

**Goal:** Remove all non-functional WebSim database storage options for Phrases, Melodies, Drums, Tunings, Multis, Libraries, and Projects. These save but do not load reliably.

### 77.1 Audit WebSim Database Usage
- [x] **Audit all `websimRoom.collection('koechlin_library')` usage:** Identify every create/update/delete/subscribe call to the WebSim library collection.
- [x] **Audit all `websimRoom.collection('koechlin_compositions')` usage:** Identify every create/update/delete/subscribe call for compositions.
- [x] **Audit all `websimRoom.collection('koechlin_env_presets')` usage:** Identify environment preset cloud storage calls.
- [x] **Map data flow:** Document what data is saved to each collection and where it's supposed to load.

### 77.2 Remove Cloud Library Storage for Phrases
- [x] **Remove "Add to Cloud Library" from context menu:** Remove the `websimRoom.collection('koechlin_library').create()` call in the ghost context menu handler (line ~6489).
- [x] **Remove cloud save from `btn-add-global-lib`:** Remove the WebSim branch from the "Add Selection to Library" button handler. Keep the local storage branch.
- [x] **Remove cloud import from `btn-lib-import`:** Remove the WebSim branch from the file import library handler.
- [x] **Remove cloud import from `file-lib-import-midi`:** Remove the WebSim branch from the MIDI import handler.

### 77.3 Remove Cloud Library Storage for Melodies, Drum Patterns, Tunings, Multis
- [x] **Remove cloud publishing for melodies:** Ensure no cloud storage path exists for melody collections.
- [x] **Remove cloud publishing for drum patterns:** Ensure no cloud storage path exists for drum patterns.
- [x] **Remove cloud publishing for tuning groups:** Ensure no cloud storage path exists for tuning groups.
- [x] **Remove cloud publishing for multi-collections:** Ensure no cloud storage path exists for multi-collections.

### 77.4 Remove Cloud Composition Storage
- [x] **Remove `btn-add-global-comp` cloud save:** Replace the `websimRoom.collection('koechlin_compositions').create()` call with local-only save.
- [x] **Remove composition cloud load:** Deprecate the cloud composition loading from `renderCompositionsLibrary`.
- [x] **Remove composition cloud update/delete:** Deprecate the update/delete buttons for cloud compositions.

### 77.5 Remove Cloud Library Global Rendering
- [x] **Deprecate `renderGlobalLibrary` cloud sections:** Replace the cloud library rendering (private/community filtering) with a local-only single section.
- [x] **Deprecate `renderCompositionsLibrary` cloud sections:** Replace with local-only composition storage.
- [x] **Remove `initGlobalLibrary` WebSim socket code:** Remove the `websimRoom.collection('koechlin_library')` subscription and sync logic.
- [x] **Remove `publishSampleToCloud`:** Remove the WebSim sample publishing function.
- [x] **Remove `publishWavetableToCloud`:** Remove the WebSim wavetable publishing function.

### 77.6 Clean Up Storage Mode Toggle
- [x] **Simplify `library-storage-toggle`:** Remove the WebSim option, default to local-only.
- [x] **Remove `libraryStorageMode` state:** Remove the `libraryStorageMode` state property and all its conditionals.
- [x] **Remove WebSim-only messages:** Remove the `websim-only-message` UI element and its references.
- [x] **Remove `sync-status-indicator`:** Remove the cloud sync indicator UI element.

### 77.7 Remove WebSim Socket Library Code
- [x] **Remove `koechlin_library` collection subscription:** Remove the `libCol.subscribe(syncLib)` call.
- [x] **Remove `koechlin_compositions` collection subscription:** Remove the `compCol.subscribe(syncComp)` call.
- [x] **Remove `koechlin_env_presets` collection subscription:** Remove the `envPresets.subscribe()` call.
- [x] **Remove `globalLibrary` variable:** Remove all references to the `globalLibrary` state variable.
- [x] **Remove `globalCompositions` variable:** Remove all references to the `globalCompositions` state variable.
- [x] **Remove `globalEnvPresets` variable:** Remove all references to the `globalEnvPresets` state variable.
- [x] **Remove `websimRoom` variable:** Remove all references to the `websimRoom` WebSim socket variable.
- [x] **Remove `currentUser` variable:** Remove all references to the `currentUser` variable.
- [x] **Remove `projectOwner` variable:** Remove all references to the `projectOwner` variable.

### 77.8 Clean Up Related UI Elements
- [x] **Remove Library tab cloud UI:** Remove the "Submit Current Composition" button, storage mode toggle, cloud composition library sections, and cloud sync status.
- [x] **Remove "WebSim Only" messages:** Remove all `websimOnlyMsg` references and hidden UI elements.
- [x] **Remove composition library rendering:** Remove the `renderCompositionsLibrary` function entirely.
- [x] **Remove `globalLocalLibrary` local storage:** Remove the `saveGlobalLocalLibrary` and `loadGlobalLocalLibrary` methods from `ProjectManager`.

### 77.9 Final Cleanup
- [x] **Remove `websim.upload` references:** Remove any remaining `websim.upload` calls for cloud library storage.
- [x] **Remove `WebsimSocket` import:** Remove the `WebsimSocket` usage from the project.
- [x] **Remove cloud library filter variables:** Remove `normalizedUsername`, `cloudSamples`, `uniqueCloudSamples` logic from `renderSampleList`.
- [x] **Remove cloud wavetable filter variables:** Remove cloud wavetable filtering from `renderWavetableList`.
- [x] **Verify no broken references:** Ensure all removed cloud library code doesn't break the application.

---

## Phase 78: Local IndexedDB Storage Enhancement

**Goal:** Replace the current `localStorage`-based persistence with a robust IndexedDB-based storage system for Projects, Phrases, Melodies, Drums, Tunings, Multis, and Libraries.

### 78.1 Create IndexedDB Database Layer
- [x] **Create `db.js` module:** Implement a new `IndexedDBService` class that handles all database operations.
- [x] **Define database schema:** Create a database named `koechlin_harmony_engine` with object stores for:
    - `projects` (auto-incrementing key)
    - `phrases` (keyed by name)
    - `melodies` (keyed by name)
    - `drumPatterns` (keyed by name)
    - `tunings` (keyed by name)
    - `multiCollections` (keyed by name)
    - `library` (keyed by name)
    - `wavetables` (keyed by name)
    - `samples` (keyed by name)
    - `envPresets` (keyed by name)
- [x] **Implement versioned schema migration:** Add `onupgradeneeded` handler to support future schema changes and recency indexes.
- [x] **Export `dbService` singleton:** Create a single instance of the service for the project.

### 78.2 Implement CRUD Operations for Projects
- [x] **`saveProject(state, projectName)`:** Save full project state to IndexedDB `projects` store.
- [x] **`loadProject(projectId)`:** Load a project by ID from IndexedDB.
- [x] **`listProjects()`:** Return a list of all saved projects with metadata (name, date, note count).
- [x] **`deleteProject(projectId)`:** Delete a project from IndexedDB.
- [x] **`updateProject(projectId, state)`:** Update an existing project in-place.

### 78.3 Implement CRUD Operations for Phrases
- [x] **`savePhrase(name, phraseData)`:** Save a phrase collection to IndexedDB `phrases` store.
- [x] **`loadPhrase(name)`:** Load a phrase by name from IndexedDB.
- [x] **`listPhrases()`:** Return a list of all saved phrases.
- [x] **`deletePhrase(name)`:** Delete a phrase from IndexedDB.
- [x] **`updatePhrase(name, phraseData)`:** Update an existing phrase.

### 78.4 Implement CRUD Operations for Melodies
- [x] **`saveMelody(name, melodyData)`:** Save a melody collection to IndexedDB `melodies` store.
- [x] **`loadMelody(name)`:** Load a melody by name from IndexedDB.
- [x] **`listMelodies()`:** Return a list of all saved melodies.
- [x] **`deleteMelody(name)`:** Delete a melody from IndexedDB.
- [x] **`updateMelody(name, melodyData)`:** Update an existing melody.

### 78.5 Implement CRUD Operations for Drum Patterns
- [x] **`saveDrumPattern(name, patternData)`:** Save a drum pattern to IndexedDB `drumPatterns` store.
- [x] **`loadDrumPattern(name)`:** Load a drum pattern by name from IndexedDB.
- [x] **`listDrumPatterns()`:** Return a list of all saved drum patterns.
- [x] **`deleteDrumPattern(name)`:** Delete a drum pattern from IndexedDB.
- [x] **`updateDrumPattern(name, patternData)`:** Update an existing drum pattern.

### 78.6 Implement CRUD Operations for Tunings
- [x] **`saveTuning(name, tuningData)`:** Save a tuning group to IndexedDB `tunings` store.
- [x] **`loadTuning(name)`:** Load a tuning by name from IndexedDB.
- [x] **`listTunings()`:** Return a list of all saved tunings.
- [x] **`deleteTuning(name)`:** Delete a tuning from IndexedDB.
- [x] **`updateTuning(name, tuningData)`:** Update an existing tuning.

### 78.7 Implement CRUD Operations for Multi-Collections
- [x] **`saveMulti(name, multiData)`:** Save a multi-collection to IndexedDB `multiCollections` store.
- [x] **`loadMulti(name)`:** Load a multi-collection by name from IndexedDB.
- [x] **`listMultis()`:** Return a list of all saved multi-collections.
- [x] **`deleteMulti(name)`:** Delete a multi-collection from IndexedDB.
- [x] **`updateMulti(name, multiData)`:** Update an existing multi-collection.

### 78.8 Implement CRUD Operations for Library
- [x] **`saveLibraryItem(name, itemData)`:** Save a library item to IndexedDB `library` store.
- [x] **`loadLibraryItem(name)`:** Load a library item by name from IndexedDB.
- [x] **`listLibrary()`:** Return a list of all saved library items.
- [x] **`deleteLibraryItem(name)`:** Delete a library item from IndexedDB.
- [x] **`updateLibraryItem(name, itemData)`:** Update an existing library item.

### 78.9 Implement CRUD Operations for Wavetables and Samples
- [x] **`saveWavetable(name, wtData)`:** Save a wavetable to IndexedDB `wavetables` store.
- [x] **`loadWavetable(name)`:** Load a wavetable by name.
- [x] **`listWavetables()`:** Return a list of all saved wavetables.
- [x] **`deleteWavetable(name)`:** Delete a wavetable from IndexedDB.
- [x] **`saveSample(name, sampleData)`:** Save a sample to IndexedDB `samples` store.
- [x] **`loadSample(name)`:** Load a sample by name.
- [x] **`listSamples()`:** Return a list of all saved samples.
- [x] **`deleteSample(name)`:** Delete a sample from IndexedDB.

### 78.10 Integrate IndexedDB with ProjectManager
- [x] **Update `ProjectManager.saveToLocalStorage`:** IndexedDB is now the durable project autosave; localStorage remains a synchronous compatibility fallback.
- [x] **Update `ProjectManager.loadFromLocalStorage`:** Startup restores the IndexedDB autosave when no local compatibility copy exists.
- [x] **Add auto-save debounce:** Implement a 2-second debounce for project autosave.
- [x] **Add project listing UI:** Create a "Load Project" modal that lists all saved projects from IndexedDB.
- [x] **Add "Save As" functionality:** Allow saving the current project under a new name to IndexedDB.
- [x] **Add "New Project" functionality:** Clear the current composition while preserving reusable assets.

### 78.11 Integrate IndexedDB with Library Tabs
- [x] **Update `renderLibrary`:** Merge IndexedDB data into state-backed Phrases, Melodies, Tunings, and Multis views.
- [x] **Update `renderDrumLibrary`:** Load drum patterns from IndexedDB.
- [x] **Update library save operations:** New collections persist to IndexedDB immediately and through debounced autosave.
- [x] **Update library delete operations:** Deleting a collection removes its placed instances and its IndexedDB record immediately.
- [x] **Update library rename operations:** Renaming updates the IndexedDB record immediately.

### 78.12 Integrate IndexedDB with Samples and Wavetables
- [x] **Update `renderSampleList`:** Load sample metadata from IndexedDB.
- [x] **Update `renderWavetableList`:** Load wavetable metadata from IndexedDB.
- [x] **Update sample save/delete:** Persist sample metadata changes to IndexedDB.
- [x] **Update wavetable save/delete:** Persist wavetable metadata changes to IndexedDB.

### 78.13 Add IndexedDB Error Handling
- [x] **Add try/catch to all DB operations:** Callers handle failures and IndexedDB transactions now reject on abort/error.
- [ ] **Add database size monitoring:** The service exposes storage estimation, but no user-facing capacity warning is wired yet.
- [ ] **Add data integrity checks:** Pending a schema-level validator for every collection payload.
- [x] **Add fallback to localStorage:** Project autosave retains a localStorage fallback when IndexedDB is unavailable.

---

## Phase 79: Permanent Local DB Storage & Clear UI

**Goal:** Make records permanent until the user manually clears them through the UI, with bulk clear and individual record options.

### 79.1 Prevent Automatic Record Clearing
- [x] **Remove auto-delete of library records:** New-project clearing now preserves reusable library items.
- [x] **Remove auto-delete of samples/wavetables:** Ensure samples and wavetables are not automatically deleted.
- [x] **Remove auto-delete on project switch:** Ensure switching projects doesn't clear library items.
- [x] **Add "lastAccessed" metadata:** Track recency metadata in the IndexedDB service.

### 79.2 Individual Record Clear UI
- [x] **Add delete button to library items:** Add a visual delete/trash button to each library item in Phrases, Melodies, Drums, Tunings, and Multis tabs.
- [x] **Add confirmation dialog:** Show a confirmation dialog before deleting individual records.
- [x] **Add delete button to sample items:** Add delete to individual sample items.
- [x] **Add delete button to wavetable items:** Add delete to individual wavetable items.
- [x] **Add delete button to project list:** Add delete to individual project entries in the Load Project modal.

### 79.3 Bulk Clear UI
- [x] **Add "Clear All" button for Phrases:** Add a bulk clear button to the Phrases sub-tab.
- [x] **Add "Clear All" button for Melodies:** Add a bulk clear button to the Melodies sub-tab.
- [x] **Add "Clear All" button for Drum Patterns:** Add a bulk clear button to the Drum Patterns sub-tab.
- [x] **Add "Clear All" button for Tunings:** Add a bulk clear button to the Tunings sub-tab.
- [x] **Add "Clear All" button for Multis:** Add a bulk clear button to the Multis sub-tab.
- [x] **Add "Clear All" button for Library:** Add a bulk clear button to the Library tab.
- [x] **Add "Clear All" button for Samples:** Add a bulk clear button to the Samples sub-tab.
- [x] **Add "Clear All" button for Wavetables:** Add a bulk clear button to the Wavetables sub-tab.
- [x] **Add "Clear All Projects" button:** Add a bulk clear button to the project controls.
- [x] **Add "Clear All Data" button:** Add a master clear button that clears all IndexedDB stores with a double confirmation.

### 79.4 Bulk Clear Confirmation Flow
- [x] **Single confirmation for specific clears:** One confirmation dialog for "Clear All [type]".
- [x] **Double confirmation for "Clear All Data":** Require the user to type "DELETE" to confirm.
- [x] **Visual feedback on clear:** Show a brief overlay notification when items are cleared.
- [ ] **Undo support for clear:** Add a brief undo window (5 seconds) after clearing.

---

## Phase 80: WAV Editor, WAM 2.0, Instruments, Context Menus, Macros, Exports, Format Support

**Goal:** Enhance the WAV editor in the Sampler tab, integrate WAM 2.0, add instrument sounds, update context menus, add macros, enhance ABC exports, add SF2/SF3/MP3 support, and upgrade notation features.

### 80.1 WAV Editor Enhancements (Sampler Tab)
- [x] **Mobile-first touch and mouse UI:** Refactor the WAV editor UI to be fully touch-enabled with large hit targets (>=44px).
- [x] **Waveform zoom gestures:** Implement pinch-to-zoom and wheel zoom on the waveform display.
- [x] **Touch-friendly selection handles:** Enlarge the trim start/end handles for touch interaction.
- [x] **Waveform overview bar:** Add a compressed waveform overview showing the visible region.
- [x] **Selection region highlighting:** Show a highlighted region for the selected portion of the waveform.
- [x] **Playback cursor overlay:** Show a moving playback cursor during waveform preview.
- [x] **Toolbar reorganization:** Group DSP tools into collapsible tool sections.
- [x] **Processing history panel:** Provide non-destructive undo/redo for applied DSP operations.
- [x] **Keyboard shortcuts:** Shift+F/O/R/T trigger fade in/out, reverse, and trim actions.
- [x] **Real-time preview:** Preview the current processed buffer before committing or saving it.

### 80.2 WAM 2.0 Testing and Integration
*Skipped: Requires example project to be provided. See task 80.2.1.*

- [ ] **SKIPPED - PENDING EXAMPLE:** WAM 2.0 integration requires example code/project to be provided before implementation.

### 80.3 Additional Instrument Sounds
*Skipped: Requires examples to be provided. See task 80.3.1.*

- [ ] **SKIPPED - PENDING EXAMPLES:** Additional instrument sounds require examples to be provided before implementation.

### 80.4 Context Menu Updates
- [x] **Group context menu items into sub-menus:** Reorganize the ghost context menu with grouped sub-menus.
- [x] **Create "Track" sub-menu:** Group "Change to [Track] Track" options under a "Track Assignment" sub-menu.
- [x] **Create "Collection" sub-menu:** Group "Add to Phrases/Melodies/Tunings" under a "Save to Collection" sub-menu.
- [x] **Create "Transform" sub-menu:** Group mutation options (Retrograde, Inversion, Augmentation, Diminution) under a "Transform" sub-menu.
- [x] **Create "Export" sub-menu:** Group collection WAV render, ABC export, and JSON copy actions.
- [x] **Create "Edit" sub-menu:** Group "Rename", "Highlight", "Pick Notes" under an "Edit" sub-menu.
- [ ] **Update Move tool context menu:** Add sub-menus for "Nudge" macros (left/right options).
- [ ] **Update Resize tool context menu:** Add sub-menus for duration changes.
- [ ] **Update Visibility tool context menu:** Add sub-menus for track filtering.
- [ ] **Update Draw tool context menu:** Add sub-menus for box types.
- [ ] **Update Select tool context menu:** Add sub-menus for selection filters.
- [ ] **Update Binaural tool context menu:** Add sub-menus for node operations.
- [x] **Add keyboard navigation:** Allow arrow keys to navigate the ghost context menus.
- [x] **Add sub-menu delay:** Add a 200ms hover delay before showing sub-menus to prevent accidental triggers.

### 80.5 Additional Common Macros
- [x] **Add "Legato" macro:** Extend selected notes to the start of the next note in the same track.
- [x] **Add "Staccato" macro:** Shorten selected notes to 50% of their current duration.
- [x] **Add "Tenuto" macro:** Lengthen selected notes to 100% of the available space before the next note.
- [x] **Add "Crescendo" macro:** Increase velocity of selected notes from first to last.
- [x] **Add "Diminuendo" macro:** Decrease velocity of selected notes from first to last.
- [x] **Add "Randomize Velocity" macro:** Apply random velocity variation within a range.
- [x] **Add "Quantize Starts" macro:** Snap all note start times to the current grid.
- [x] **Add "Quantize Ends" macro:** Snap all note end times to the current grid.
- [x] **Add "Arpeggiate" macro:** Stagger selected chord notes by the current grid step.
- [x] **Add "Roll" macro:** Rapidly alternate selected notes as a tremolo.
- [x] **Add "Swing" macro:** Apply swing timing to selected notes (offset every other 8th note).
- [x] **Add "Transpose Up Octave" macro:** Quick octave up for selected notes.
- [x] **Add "Transpose Down Octave" macro:** Quick octave down for selected notes.
- [x] **Add "Double Time" macro:** Halve the duration of all selected notes.
- [x] **Add "Half Time" macro:** Double the duration of all selected notes.
- [x] **Add "Mirror Pitch" macro:** Mirror selected notes around a center pitch.
- [x] **Add "Compress Velocity" macro:** Compress velocity range of selected notes.
- [x] **Add "Expand Velocity" macro:** Expand velocity range of selected notes.
- [x] **Register all new macros in `macroSettings`:** Add each new macro to the state and settings modal.
- [x] **Add keybinding support:** Allow users to assign custom keyboard shortcuts to macros.
- [x] **Add toolbar pinning:** Allow users to pin macros as quick-access toolbar buttons.

### 80.6 Advanced ABC Musical Notation Exports
- [ ] **Add multi-voice ABC output:** Support multiple voices in ABC export (V:1, V:2, etc.).
- [ ] **Add chord symbols:** Include chord symbols above the staff in ABC notation.
- [ ] **Add dynamics and articulations:** Map MIDI velocity to ABC dynamics (!pp!, !mf!, !ff!, etc.).
- [ ] **Add tempo markings:** Include tempo markings in the ABC header.
- [ ] **Add time signature:** Include the current time signature in the ABC header.
- [ ] **Add key signature:** Include the current key signature in the ABC header.
- [ ] **Add bar lines:** Properly insert bar lines based on time signature.
- [ ] **Add tuplets:** Support tuplet notation in ABC output.
- [ ] **Add repeats:** Support repeat signs in ABC output.
- [ ] **Add lyric support:** Optional lyrics line below the melody.
- [ ] **Add ornamentation:** Support trills, turns, mordents in ABC notation.
- [ ] **Add validation:** Validate ABC output before downloading.
- [ ] **Add preview:** Show a preview of the ABC notation before export.
- [ ] **Add ABC import:** Allow importing ABC notation to populate notes.

### 80.7 SF2/SF3 Support
*Skipped: Requires example code to be provided. See task 80.7.1.*

- [ ] **SKIPPED - PENDING EXAMPLE CODE:** SF2/SF3 support requires example code to be provided before implementation.

### 80.8 MP3 Support
*Skipped: Requires example code to be provided. See task 80.8.1.*

- [ ] **SKIPPED - PENDING EXAMPLE CODE:** MP3 support requires example code to be provided before implementation.

### 80.9 Musical Notation Features/Tools Upgrades
*Skipped: Requires example project to be provided. See task 80.9.1.*

- [ ] **SKIPPED - PENDING EXAMPLE PROJECT:** Musical notation upgrades require an example project to be provided before implementation.

---

## Phase 81: Multi-Collection Groups & Note Collection Scale Considerations

*Goal: Complete remaining work on multi-collection groups and scale-aware collection dropping.*

- [x] **Complete Multi-Collection UI polish:** Ensure the "Multi" collection type works fully in the UI.
- [x] **Scale-aware collection dropping:** Implement conversion logic for dropping a Multi, Phrase, Melody, or Tuning into a destination composition with a differing scale.
- [x] **Instance ID alignment sync:** Ensure all constituent collections are added with correct instance IDs.

---

## Phase 82: Wavetable & Library Persistence Cleanup

*Goal: Finalize remaining wavetable features and persistence.*

- [x] **Lazy-load wavetable frames:** Load wavetable frames on-demand on first voice use.
- [ ] **Collaborative wavetable editing:** Skipped for now because Phase 77 deliberately removed the unreliable WebSim cloud-storage/socket dependency; a new collaboration backend/protocol is required.

---

## Phase 83: Workflow & Collaboration

*Goal: Complete remaining collaboration features.*

- [ ] **CRDT-Based Conflict Resolution:** Implement Yjs or custom CRDT logic for concurrent multi-user editing (task 380).
- [ ] **Sample-Accurate CC Automation:** Bridge spline data to AudioWorklet parameters (task 404).
- [ ] **Multi-Step AI Pathfinding:** Integrate A* search for multi-bar voice-leading optimization (task 405).
- [ ] **Geometric Tuning Visualizer:** Add SVG pitch circle to Tuning Modal (task 406).
- [x] **Scala Standard Validation:** Upgrade SCL parser to support descriptions, comments, ratios, cents, count validation, and actionable errors (task 407).
- [x] **Binaural Cycle Detection:** Prevent recursive parent-child loops in spatial routing (task 408); manual links, auto-chains, selection chains, and color resolution are guarded.
- [ ] **CRDT-Lite Data Sync:** Skipped because cloud collaboration was removed in Phase 77 and no replacement transport/protocol was supplied.
- [ ] **Presence Avatars:** Skipped because there is no active collaboration transport after Phase 77.
- [x] **Lasso Priority Logic:** Prioritize the smallest-area ghost boxes (task 411).
- [ ] **Discrete Math Audit:** Most scheduling/mutation paths use ticks, but residual float-step arithmetic remains in legacy UI/export code.
- [x] **Advanced Part Filtering:** Select filtering and overlap-aware Harmony-to-SATB explosion are implemented (task 246).
---

## Phase 84: Modeled Instrument Audio Realism — Full Pipeline Diagnostic

**Goal:** Fix the modeled/physical instruments (drums, cymbals, bells, additive partials) so they reproduce realistic acoustic sound instead of the current synthetic default patches.

### 84.0 Audio Stream Diagnostic (completed)

**Full playback signal flow (live):**
`Note event (scheduler/main.js:797-809 → audioEngine.playNote | triggerAttack | triggerRelease)`
→ `audioEngine.getFrequency()` (audio.js:784) — computes a frequency from the note name (tuning-aware)
→ `audioEngine.instruments[type]` dispatch (audio.js:890-933, 990-1033)
  - `drums` → `kick/snare/hihat` (built-in Membrane/Noise/MetalSynth, audio.js:881-888 / 980-988)
  - `additive` (isAdditive, `tubular-bell`/`tibetan-bowl`/`sigismund-bell`/`wine-glass`/`church-bell`) → custom per-partial oscillator spawn (audio.js:711-739)
  - worklet voices (`WorkletKSVoice` pluck, `WorkletFMVoice`, `WorkletWavetableVoice`) → AudioWorklet FPGA-style processors (audioProcessors.js)
  - standard PolySynth patches (`saw`/`sub`/`pad`/`sine`/`am`/`choir`/`drum-model`/`cymbal`/`shaker`/`scraper`)
→ per-track `mixer[track]`: `gain → Panner3D(HRTF) → EQ3 → compressor → distortion → reverb (CrossFade A/B) → masterVCA → limiter → destination` (audio.js:341-398)

**Signal flow (offline render / export):** `renderOffline` (audio.js:1108-1193) builds a NEW hardcoded stack (`melody=Synth MELODY_OPTS`, `harmony=AMSynth HARMONY_OPTS`, `bass`, `pad`, `rhythm=MembraneSynth`) — it does NOT reuse the live selected modeled instruments.

### 84.1 Root-Cause Analysis (completed)

- [x] **`getFrequency` returns a note-NAME string (e.g. "C4"), not a numeric Hz, for 12tet** — audio.js:790 `return simplifiedPitch`. Tone.PolySynth tolerates note names, but the additive/modeled trigger path multiplies it arithmetically → `NaN`.
- [x] **Additive trigger multiplies `freq * p.ratio` where `freq` is a string** — audio.js:721 produces `NaN` oscillator frequency → bells/partials don't sound or produce garbage.
- [x] **Additive `triggerAttackRelease` ignores the note duration** — audio.js:737 just forwards to `triggerAttack`; partials ring their full preset decay regardless of the played note length.
- [x] **Additive voices have NO polyphony/voice infrastructure** — each attack spawns raw oscillators (audio.js:717-734); there is no release/gate, no voice stealing, and `triggerRelease` (audio.js:939-954) is undefined for the `Tone.Gain`-based additive node → release throws and tails accumulate.
- [x] **`renderOffline` (export) ignores the modeled instrument selection** — it hardcodes Synth/AMSynth/MembraneSynth (audio.js:1132-1168) instead of rendering the exact live modeled patches; SATB voices reference live `this.instruments[]` (audio.js:1164) which are wrong in the offline context.
- [x] **`drum-model` & `cymbal` are generic patches, not physical models** — `drum-model` = `Tone.MembraneSynth` (a kick-boom), `cymbal` = `Tone.MetalSynth` (audio.js:685-702); neither models the struck body/bar realistically; velocity/attack mapping to physical excitation is missing.

### 84.2 Fix Frequency/Note-Name Handling (critical)
- [x] **Make `getFrequency` always return numeric Hz** — 12-TET and alternate-tuning paths return finite numeric Hz.
- [x] **Convert to numeric Hz before additive partial math** — additive and physical voices use the guarded numeric frequency path.
- [x] **Add a strict numeric guard everywhere `freq` feeds `setValueAtTime`** — invalid frequencies are rejected with an instrument/pitch warning.

### 84.3 Additive (Bell/Bowl) Realism
- [x] **Respect note duration in `triggerAttackRelease`** — partial cutoffs are capped at attack plus note duration.
- [x] **Add a real `triggerRelease` for additive voices** — active partial gains ramp to silence on release.
- [x] **Track spawned oscillators for cleanup** — voices retain oscillator/gain handles and disconnect after release.
- [x] **Add light polyphony cap for additive voices** — oldest voices are stolen above the per-track cap.
- [ ] **Tune partial amplitudes & decays to measured bell/body responses** — verify `ADDITIVE_VOICES` (audio.js:60-120) against real partial tables; correct the `* 0.6` decay scaling and `velAmp = 0.28` floor so struck/soft dynamics read musically.

### 84.4 Physical Drum & Cymbal Models
- [x] **Replace `drum-model` MembraneSynth with a struck-drum physical model** — body/head partials include attack pitch-droop and damping.
- [x] **Replace `cymbal` MetalSynth with a plate/cymbal model** — inharmonic partial stack plus an airy noise tail.
- [x] **Map velocity to physical excitation** — velocity controls amplitude and upper-partial brightness.
- [x] **Add per-note pitch handling for modeled drums** — modeled drum voices derive partial frequencies from the played note.

### 84.5 Worklet Voice Realism
- [x] **Verify `WorkletKSVoice` pluck timbre** — the KS processor now exposes guarded per-voice damping and finite-frequency handling.
- [x] **FM `WorkletFMVoice` parameter pass-through** — harmonicity and modulation index are passed to AudioWorklet parameters.
- [x] **Confirm worklet polling starts all voices** — worklet loading is gated and Tone fallbacks remain active when loading fails.

### 84.6 Offline Render Parity (live == export)
- [x] **Make `renderOffline` use the exact selected modeled instruments** — modeled tracks reuse the selected live partial model; standard tracks now follow the selected mixer instrument with a deterministic offline fallback.
- [x] **Fix SATB/speciable parsing in offline render** — `soprano`, `alto`, `tenor`, and `harmony_bass` resolve to their own offline track instances.
- [x] **Apply the same modeled trigger logic in `renderOffline`** — additive durations, voice caps, and velocity excitation are shared with the live model.
- [ ] **Add an A/B regression check** — render the same 4-bar phrase live and offline and confirm the modeled instruments sound identical.

### 84.7 Testing & Verification
- [ ] **Add an instrument smoke test** — programmatically trigger each modeled instrument (`pluck`, `fm`, `drum-model`, `cymbal`, `tubular-bell`, `tibetan-bowl`, `sigismund-bell`, `wine-glass`, `church-bell`, `shaker`, `scraper`) across C3–C5 and assert non-`NaN` frequencies and finite RMS output.
- [ ] **Verify tuning integrations** — confirmed modeled instruments correctly respond to `12tet`/`scala`/`just`/`31tet`/`53tet` tuning changes (audio.js:533-536, 784-854).
- [ ] **Manual listen pass** — with modeled bell, drum, and cymbal patches, confirm the attacks, decays, and note-stops are realistic and that note tails cut promptly on `triggerRelease`.

---

## Phase 85: Professional Review Remediation — Persistence, QA, Export, and Maintainability

**Source:** `Review.md` (2026-08-12 professional project review). These tasks are the extracted enhancement and remediation opportunities from the review.

### 85.1 Persistence Integrity and Recovery

- [ ] **Persist schema/version metadata with every project snapshot:** Add a schema version and monotonic `savedAt` value to IndexedDB autosaves and exported project payloads.
- [ ] **Implement newest-valid snapshot arbitration:** Validate localStorage and IndexedDB snapshots, then restore the newest valid record instead of choosing solely by storage availability.
- [ ] **Add collection payload validators:** Validate required IDs, names, note arrays, tick/duration fields, sample URLs, and wavetable frame shapes before writes.
- [ ] **Add user-facing storage telemetry:** Show IndexedDB used/quota estimates and warn before large sample or wavetable writes.
- [ ] **Add five-second clear undo:** Snapshot affected IndexedDB records and in-memory state, expose an undo action for five seconds, and restore atomically when requested.

### 85.2 Audio and Timing Regression Coverage

- [ ] **Create deterministic modeled-instrument fixtures:** Cover C3–C5 for pluck, FM, drum-model, cymbal, bells, shaker, and scraper with fixed seeds/parameters where randomness exists.
- [ ] **Add live-vs-offline A/B render checks:** Compare duration, peak, RMS, and bounded waveform error for a four-bar fixture across selected instruments and SATB tracks.
- [ ] **Complete the integer-tick boundary audit:** Make ticks canonical in arrangement, UI mutation, MIDI, ABC, and WAV export paths; derive fractional steps only for display.
- [ ] **Add tuning regression fixtures:** Verify 12-TET, Scala, just, 31-TET, and 53-TET reference pitches and octave behavior.
- [ ] **Calibrate physical-model partial tables:** Replace heuristic bell/bowl/drum/cymbal amplitudes and decay constants with documented measured or literature-derived tables.
- [ ] **Add repeatable manual listening acceptance notes:** Record expected attack, decay, pitch-droop, release, and tail behavior for each modeled family.

### 85.3 ABC Notation Contract

- [ ] **Define a supported ABC feature subset:** Document voice, meter, key, duration, bar, chord, dynamic, tuplet, repeat, lyric, and ornament semantics.
- [ ] **Upgrade ABC export encoding:** Implement correct bar construction, tuplets, repeats, chord symbols, dynamics/articulations, lyrics, ornaments, and per-voice metadata.
- [ ] **Add ABC validation and preview:** Validate generated output and show a copyable preview before download.
- [ ] **Add ABC import:** Parse the supported subset into notes, voices, tempo, meter, key, lyrics, and articulations with actionable errors.
- [ ] **Add ABC golden fixtures:** Round-trip representative exports/imports and compare normalized musical events.

### 85.4 Maintainability and UX Quality

- [ ] **Extract a bootstrap/hydration module from `main.js`:** Separate DOM construction, local/IndexedDB hydration, side-effect ordering, and startup completion.
- [ ] **Extract export services from `main.js`:** Isolate MIDI, WAV, ABC, MusicXML, project, stem, and collection export behavior behind testable functions.
- [ ] **Improve sample-editor viewport navigation:** Make the overview window draggable and show exact sample/time coordinates for zoom and trim handles.
- [ ] **Run an accessibility pass:** Add accessible names, focus management, keyboard operation for core library actions, and non-canvas alternatives for essential note editing.
- [ ] **Complete CSS token migration:** Replace remaining hard-coded theme colors and reduce duplicated `!important` overrides.

### 85.5 Collaboration Architecture Gate

- [ ] **Write a collaboration architecture decision record:** Specify transport, identity, authorization, conflict policy, offline behavior, persistence, and privacy boundaries before implementing CRDT/presence features.
- [ ] **Implement CRDT-Lite only after the architecture decision:** Scope synchronization to note/instance edits with deterministic conflict resolution and migration support.
- [ ] **Add presence avatars only after identity/transport are available:** Define remote cursor lifecycle, stale-user expiry, and accessible labels.

### 85.6 Remote Module Trust

- [ ] **Add a remote WAM trust boundary:** Require explicit confirmation for third-party module URLs, show the origin, and support an allowlist for trusted WAM hosts.
- [ ] **Document remote-module privacy/security behavior:** Explain that custom AudioWorklet/WAM code executes in the page context and can affect audio processing.
