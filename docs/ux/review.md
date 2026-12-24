# UX review

Review of Impossible Elevator against the human-centered application design standard (HCADS 1.1.0) and its copy companion (HCAC 1.0.0) from [design-agent-skills-marketplace](https://github.com/otey247/design-agent-skills-marketplace).

## Scope

| Field | Value |
| --- | --- |
| Product and build | Impossible Elevator. Before: commit `8c73a0f`. After: branch `claude/human-centered-ux` |
| Review date | December 24, 2026 |
| Reviewer | Claude (AI agent). No human participants |
| Environment | Local production build in headless Chromium with software rendering |
| Primary tasks | Enter the elevator. Get to a floor. Walk out and explore. Return. Find floor 13. Recover from a problem |
| Sizes and input | 1280×720, 1120×632, 800×500, 390×664, 750×342 and 320×568. Mouse, keyboard only, touch, single clicks |
| Profile | The standard's visual profile, plus the project's amber as its one accent |

## Outcome

A visitor can now see every floor, reach any of them from anywhere, get back without searching, and leave the hidden floor when they want. The same can be done with a mouse, a keyboard alone, touch or single clicks. The checks below ran against the built app. They do not show that people find it easy to use, and no screen reader was used.

## Findings

Severity: **high** means a task could not be finished by some visitors, **medium** means it took guesswork or caused discomfort, **low** means friction.

| ID | Before | Requirement | Severity | After |
| --- | --- | --- | --- | --- |
| F1 | Panel numbers were dark on dark metal and could not be read from the doors. On a phone the panel was outside the view | VIS-01, VIS-03 | High | Pale buttons with black numbers. Phones start further back, with the whole panel in view |
| F2 | Floors could only be chosen by hitting a 3D button, which a keyboard or screen reader could not do | A11Y-02, TASK-04 | High | **Choose a floor** opens a list with number, name and visited state |
| F3 | The keyboard could not turn the view, and Enter or Space on a focused button also pressed something in the world | A11Y-02 | High | Arrow keys turn. Keys go to the focused control only |
| F4 | Walking and looking needed dragging or held keys | A11Y-06 | High | Click or tap a spot to face it and walk there |
| F5 | After using a doorway between floors, a call button could leave the elevator unable to arrive | INT-04 | High | The call works, and **Return to the elevator** is always available on a floor |
| F6 | Floor 13 ran for about 85 seconds with no way out | INT-02 | Medium | **Skip to the lobby** works at every stage |
| F7 | Flickering lights could change on every frame. There was no motion setting | A11Y-06 | High | Each light level is held for at least 0.18 seconds. **Reduce motion and flicker** is on the start screen and in the menu, and follows the system setting |
| F8 | Three instructions appeared at once and left after nine seconds, on top of the caption on phones | INT-05, VIS-01 | Medium | One step at a time, until it is done. All messages share one column and cannot overlap |
| F9 | Pressing a button during a ride or while standing in the doorway did nothing | INT-01, INT-03 | Medium | A new choice changes the destination. A blocked door says why and continues when clear |
| F10 | Load errors showed a raw message and no next step. A browser without WebGL showed a page that never finished loading | INT-04, VIS-06 | High | Three failure screens, each with a cause and a next step |
| F11 | Captions depended on audio and disappeared with it | A11Y-03 | Medium | Captions work without audio and can be turned off |
| F12 | The end of floor 13 said the whole building had been seen, whatever had been visited | TASK-03, INT-01 | Low | The count is real |
| F13 | Loading messages described things that were not happening | INT-01 | Low | Position and total |
| F14 | Page zoom was blocked on phones. Several controls were under 44 pixels | A11Y-04 | Medium | Zoom allowed. Controls in the elevator are at least 44 pixels |
| F15 | Focus was invisible, the help panel was not a dialog, and the world kept running behind it | A11Y-01, A11Y-02 | Medium | Visible focus ring, native dialogs, world paused |
| F16 | Progress and preferences were lost on reload | INT-05 | Low | Saved in the browser, with a way to clear visits |

Every text change is in [copy-changes.md](copy-changes.md), with the reason for each. The [machine-readable version](copy-changes.jsonl) holds the exact strings.

## Coverage

| Requirement | Status | Evidence |
| --- | --- | --- |
| TASK-01 to TASK-04 | Pass | Task checks in `scripts/ux.mjs` |
| COPY-01 to COPY-06 | Pass, with limits | 110 strings reviewed. Understanding by real visitors not tested |
| INT-01 to INT-06 | Pass | Ride, redirect, blocked door, skip, reload and failure checks |
| INT-07 | Pass | Shortcuts F, R, H and M, shown on buttons or in the menu |
| INT-08 | Not applicable | No shared data or repeated writes |
| VIS-01 to VIS-06 | Pass | Captures at the sizes above, including forced colors. Start, loading, empty, failure and finished states |
| A11Y-01, A11Y-05 | Not tested with a screen reader | Names, roles and live regions are present in the markup |
| A11Y-02 | Pass | Keyboard-only visit, focus in and out of dialogs |
| A11Y-03 | Pass | Interface text contrast from 10.1:1 to 18.9:1. The arrival title sits over the 3D scene with a shadow and was not measured |
| A11Y-04 | Pass | No sideways scrolling at 320 pixels |
| A11Y-06 | Pass, with limits | Single-click walking and reduced-motion checks. Flash rate comes from the timing in code. No photosensitivity analysis was run |
| AI-01 to AI-06 | Not applicable | No AI features. The announcements are fixed recordings |

## Verification performed

| Check | Procedure | Result |
| --- | --- | --- |
| Interaction checks | `npm test`, 15 checks | All pass, no console errors |
| Floor tour | `npm run test:tour` on L, 2, 7, 9, 12, 21, 44 and -3 | No console errors |
| Playthrough | `npm run test:playthrough` | Rides, walking out and back, and the reveal pass. The end of floor 13 is covered by the interaction checks |
| Copy records | `hcac.py report` and `verify` | Records match the before and after inventories |
| Text contrast | Computed colors of visible text | 10.1:1 or higher |

## Not tested

- People using it for the first time
- NVDA, JAWS, VoiceOver or TalkBack
- Firefox, Safari and physical phones
- Frame rate and flash rate on real graphics hardware
