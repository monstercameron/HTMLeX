# Changelog

## 1.3.0 · 2026-12-20

- Preserve streamed swap order and trailing HTML. Report truncated fragments and suppress stale responses and unsafe partial retries.
- Capture form data and the submitter at submission. Preserve URL fragments and avoid double navigation.
- Add opt-in HTTP 422 validation and same-origin request markers, scoped initialization and disposal, and data attribute aliases for strict renderers.
- Offer negotiated gzip and Brotli for eligible responses while preserving progressive fragment delivery.
- Refresh the npm lockfile and check packed version metadata against the package manifest.

## 2026-04-30

Repository hardening and quality follow-up:

- Hardened browser runtime boundaries across actions, DOM updates, fragments, hooks, registration, URL state, cache, fetch helpers, websocket handling, scheduling, and diagnostics so hostile browser APIs, malformed attributes, stale elements, broken collection methods, and unstringifiable values fail closed instead of breaking app flows.
- Hardened server and feature routes for request IDs, typed/html response helpers, streaming writes, Socket.IO namespaces, chat history, demo catalog loading, todo persistence locks, TLS certificate generation, shutdown handling, and structured logging.
- Expanded diagnostics serialization on both browser and server paths for circular objects, `BigInt`, dates, buffers, typed arrays, DOM/event-like payloads, deep payloads, and hostile getters.
- Strengthened sequential behavior and cleanup for queued API calls, DOM swap queues, delayed signals, abort controllers, timers, subscriptions, custom elements, and mutation-observer registration churn.
- Hardened render/component helpers and TypeScript declarations so malformed props, hostile arrays/getters, invalid routes, and unsafe target metadata normalize safely.
- Extracted shared script-check utilities and hardened repository quality gates for syntax, modernization, dependency, license, package, pack, release-version, safety, and text hygiene checks.
- Added broad unit coverage for the hardened surfaces, including actions, app bootstrap, browser helpers, websocket payloads, certificates, chat, components, demos, DOM diffing, fragments, hooks, rate limiting, registration, rendering, responses, server logging, sockets, streaming routes, todo routes, and custom elements.
- Re-ran the complete quality gate after the hardening passes: text, lockfile, release, dependency, license, syntax, modern JavaScript, safety, package, pack, publint, type resolution, lint, audit, unit coverage, and Playwright e2e checks.

## 2026-04-29

Reviewed prior repository history before this release. The earlier commits built the demo catalog, todo demo, arbitrary targeting and removal strategies, multi-fragment updates, click counter, signal chaining, loading states, websocket/live-update demos, sequential queuing fixes, debounce behavior, non-sequential cancellation, target removal handling, logger revisions, and README updates.

This update hardens that surface and packages it for repeatable testing:

- Reworked the playground shell with Bootstrap 5, a more polished catalog/workspace layout, and HTML snippets for every demo example.
- Simplified the dev server to HTTPS over Express with generated local certificates and removed committed certificate artifacts.
- Tightened HTMLeX registration, cleanup, timer, subscription, socket, cache, source, target, and fragment handling to avoid stale listeners, stale swaps, accidental global source matches, duplicate fragment timers, and unnecessary modifier-only registrations.
- Added extensive Playwright coverage for the demo pages, complex page scenarios, interceptors, edge cases, and browser-context property behavior.
- Added unit coverage for rendering, components, cache behavior, route registration, rate limiting, and streaming routes.
- Updated dependencies, test scripts, Playwright configuration, and package lock data.

Review hardening pass:

- Corrected `sequential` behavior so queued API calls start one at a time, not concurrently with only delayed DOM swaps.
- Treated error-status fragments as failed swaps that can render content while skipping success-only side effects such as `publish`, `Emit`, URL updates, and caching.
- Removed lifecycle hook clearing from the public browser entry point and kept hook reset behind the test-only helper path.
- Routed direct Socket.IO chat messages through the same normalized history path used by HTTP chat submissions.
- Aligned package metadata with the documented release version and browser runtime entry point.
- Tightened README language around DOM diffing so it describes the current practical behavior instead of overclaiming advanced state preservation.

Second review hardening pass:

- Added keyed DOM reconciliation and live-state preservation for focused controls and media elements during compatible diffs.
- Added configurable retry pacing with `retrydelay`, `retrybackoff`, and `retrymaxdelay` plus dashed aliases.
- Added a formal custom-element adapter through `defineHTMLeXElement()` and `createHTMLeXElementClass()`.
- Added TypeScript declarations for browser runtime APIs, app helpers, and render helpers.
- Expanded package exports to expose the browser runtime, app helpers, and render helpers without using the side-effectful server entry as the package main.

Release-quality pass:

- Upgraded the server dependency line to Express 5 and made route-introspection tests tolerant of Express 4 and 5 internals.
- Added an explicit package `files` allowlist so published tarballs contain the runtime source and docs without tests, CI config, or large demo media.
- Removed unreferenced large demo recordings from the repository and ignored local media artifacts.
- Added explicit ESM `import` conditions to all package export entries and blocked CommonJS `require` resolution from falling through to ESM files.
- Added `typesVersions` mappings for the documented `htmlex/app` and `htmlex/render` subpaths.
- Added missing `LICENSE` and `CONTRIBUTING.md` files, aligned README licensing with `package.json`, and included both docs in the package allowlist.
- Added a dependency-free package metadata check to the quality gate so export targets, TypeScript subpath mappings, required docs, license alignment, keywords, author metadata, and stray package tarballs are validated automatically.
- Tightened the package metadata check to keep production dependency auditing at moderate-or-higher severity.
- Tightened the package metadata check to verify exported runtime and declaration targets, `typesVersions` targets, and package allowlist entries exist on disk.
- Tightened the package metadata check to reject oversized tracked files before binary artifacts bloat the source repository again.
- Added `npm run check:pack` to the quality gate so `npm pack --dry-run` size and contents are enforced in CI.
- Added `publint` and Are The Types Wrong checks to the quality gate so package metadata and TypeScript entrypoint resolution are validated automatically.
- Expanded the safety gate to scan root JavaScript configuration files in addition to scripts, source, and tests.
- Replaced scratch todo seed data with useful demo items and made the package/project check reject placeholder-like todo seeds.
- Removed stale Tailwind-era gradient metadata from the demo catalog and component wiring.
- Added real demo detail pages for catalog Learn More links, plus unit and browser coverage that those links resolve.

Follow-up quality pass:

- Modernized remaining runtime loops and queues, tightened naming, and extracted clearer helpers around target resolution, timer handling, sockets, logging, and fragment responses.
- Added a dependency-free syntax check to the quality gate and direct unit coverage for shared fragment response helpers.
- Re-ran the complete quality suite: syntax check, unit tests, and full Playwright e2e coverage.

Diagnostics and error-boundary pass:

- Added structured server logging with timestamps, scopes, request IDs, route names, status codes, durations, and normalized error payloads.
- Added Express request context, route wrapping, 404 handling, and unhandled route error middleware so failures return debuggable request IDs.
- Replaced feature-route `console.error` calls with request-aware warnings and errors across todos, demos, streaming, chat, sockets, TLS setup, and shared response helpers.
- Added a browser runtime error boundary for uncaught errors and unhandled promise rejections through the HTMLeX logger.
- Added unit coverage for server logger normalization and request-ID diagnostics on missing routes.

Diagnostics follow-up:

- Added an in-browser HTMLeX diagnostics ring buffer and `htmlex:log` event stream so warnings, errors, and runtime-boundary failures can be inspected from DevTools or tests.
- Added optional JSON server-log formatting via `HTMLEX_LOG_FORMAT=json` and dynamic `HTMLEX_LOG_LEVEL` handling.
- Added browser e2e coverage for warning/error diagnostics and runtime-boundary logging, plus cleaner unit-test output for expected warning paths.

Diagnostics serialization hardening:

- Made server JSON/text logs safe for circular objects, `BigInt`, buffers, typed arrays, dates, functions, symbols, deep objects, and oversized payloads.
- Made browser diagnostics entries safe and bounded for circular payloads, `BigInt`, DOM elements, events, deep objects, and oversized arrays/objects.
- Added `Logger.diagnostics.snapshot()` and `Logger.diagnostics.last(level)` helpers for easier DevTools and test inspection.
- Hardened timer callbacks so stale timers skip work when their `timer` attribute has changed or been removed before the callback runs.
- Added active timeout cleanup when a registered timer's `timer` attribute changes or is removed.
- Stopped timer-only elements from attaching inert click handlers or logging themselves as publish actions.

ESNext modernization pass:

- Replaced legacy ES module path shims with `import.meta.dirname` and `import.meta.filename`.
- Converted Node runtime imports to explicit `node:` specifiers and modernized parsing calls to `Number.parseInt`.
- Moved TLS certificate loading and generation off synchronous filesystem/process APIs.
- Updated server entry points and the syntax checker to use top-level `await` with explicit startup error handling.
- Added a Node engine floor for the ES module runtime APIs used by the app.

ESNext modernization follow-up:

- Expanded the syntax gate to include repository scripts.
- Flattened delayed streaming routes into direct `async`/`await` control flow with a shared response-delay helper.

ESNext syntax coverage follow-up:

- Expanded the syntax gate to walk JavaScript from the repository root, including root-level tool configuration.
- Made syntax-file discovery deterministic and added `.cjs` coverage while ignoring generated and dependency directories.

ESNext timer modernization follow-up:

- Replaced Node-side promise-wrapped test and streaming delays with `node:timers/promises`.

Modern JavaScript quality gate:

- Added a repo-wide modern JavaScript check to block CommonJS syntax, legacy ESM path shims, sync Node filesystem/process APIs, bare builtin imports, raw `parseInt`, `var` declarations, and Node-side promise-wrapped timer delays.
- Wired the modernization gate into `npm run quality`.

Modern async cleanup:

- Converted remaining runtime `Promise.resolve` flows to direct `async` returns.
- Extended the modern JavaScript gate to block `Promise.resolve` and `Promise.reject` helper usage.

Unit coverage expansion:

- Added focused unit coverage for browser helper modules covering signal cleanup, target parsing, URL state updates, fetch timeout handling, cache expiry, scheduled updates, diagnostics logging, and Socket.IO client connection cleanup.
- Added server-side unit coverage for chat message validation/history capping, explicit TLS option loading, and Socket.IO namespace setup.

Todo and demo unit coverage expansion:

- Added unit coverage for todo route handlers, including widget/list rendering, create/update/delete validation, 404 paths, persistence writes, and invalid JSON recovery.
- Added unit coverage for demo catalog rendering and demo component declarative attributes across notifications, chat, sockets, signals, polling, hover, sequential, and loading examples.
- Added direct DOM update unit coverage for append/remove target strategies and `htmlex:dom-updated` event dispatch.

Full-surface unit coverage pass:

- Expanded unit coverage from 53 to 96 tests across action handling, registration, DOM diffing, fragment parsing, browser Socket.IO payload normalization, runtime error boundaries, cache TTL behavior, rate-limit event snapshots, and renderer contracts.
- Added direct unit coverage for streaming route handlers, process steps, socket namespace timers, certificate fallback reads, server logger helper output, and non-array todo persistence handling.
- Re-ran the complete quality suite: syntax check, modern JavaScript gate, 96 unit tests, and 86 Playwright e2e tests.

Runtime branch unit coverage follow-up:

- Expanded unit coverage from 96 to 102 tests across non-GET action serialization, multi-select and file controls, source fallback selectors, `Emit` and `publish` signal timers, browser logger payload serialization, polling cleanup, auto/prefetch/lazy registration, and mutation-observer cleanup.
- Improved unit coverage for the highest-risk browser runtime modules, including `actions.js`, `logger.js`, and `registration.js`.
- Re-ran the complete quality suite: syntax check, modern JavaScript gate, 102 unit tests, and 86 Playwright e2e tests.

Test determinism follow-up:

- Made unit test files run serially so shared environment variables and temporary persistence fixtures cannot contend across test processes.

Repository hygiene follow-up:

- Added a text hygiene check for LF endings, final newlines, trailing whitespace, and UTF-8 BOM rejection.
- Added a lockfile reproducibility check using `npm ci --ignore-scripts --dry-run`.
- Added a dependency tree check for missing or invalid non-optional dependency resolutions.
- Added a dependency license policy check with explicit MIT overrides for packages whose lockfile metadata omits known license data.
- Aligned the Node engine range, `.node-version`, `.npmrc`, and CI matrix with the Node versions required by the repository toolchain.
- Expanded the CI matrix to cover Node 24 in addition to the minimum supported Node 20 and Node 22.
- Aligned JavaScript scanners and ESLint ignores with generated coverage and media artifact directories.
- Hardened the GitHub Actions quality workflow with read-only repository permissions and an explicit timeout.
