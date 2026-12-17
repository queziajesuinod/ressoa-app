# Contributing to ReaCut

Bug reports, documentation improvements, and pull requests are welcome.

1. Include your OS, ReaCut version, reproduction steps, and expected behavior in bug reports. For media issues, use a minimal sample that can be shared publicly.
2. Discuss substantial feature changes in an issue before starting a large implementation.
3. Run `npm run check` for code changes. For desktop interactions or export changes, run the relevant workflow checks and describe the results in your PR. [Validation](docs/VALIDATION.md)

Use media you own or can redistribute. Keep private projects, caches, credentials, and raw `.research/` data out of contributions.

## Run from source

Use Node.js 26 or newer, or Node.js 24.11+ on the 24.x line, with npm. Install FFmpeg and FFprobe with H.264 (`libx264`) and AAC encoding support.

```sh
npm ci
npm run dev
```

Put the media tools on `PATH` or select them in ReaCut settings. [Media tools](docs/MEDIA_TOOLS.md) · [Demo project](docs/DEMO.md)

## Build installers

- **Mac with Apple silicon.** Install Xcode Command Line Tools, then run `npm run dist:mac:installer`. The first build compiles the bundled media tools. Find the DMG and ZIP in `release/`. [macOS build details](docs/MEDIA_TOOLS.md#重建)
- **Windows x64.** Prepare the [Windows media bundle](docs/MEDIA_TOOLS.md#windows-x64), then run `npm ci`, `node node_modules/electron/install.js`, `npm run licenses`, and `npm run dist:win` on Windows x64. Find the EXE in `release/`.

## Project documentation

[Architecture](docs/ARCHITECTURE.md) · [Feature plan](docs/WEEKLY_TODO.md) · [Changelog](CHANGELOG.md) · [Draft import coverage](docs/CAPCUT_INTEROP.md)

ReaCut's independently written editor was informed by research with REA. [Research notes](docs/research/REA_FINDINGS.md) · [Made with REA](https://madewithrea.com/builds/reacut-open-source-video-editor-rebuilt-from-rea-assisted-jianying-cap) · [Awesome REA](https://github.com/reacher-z/Awesome-REA)
