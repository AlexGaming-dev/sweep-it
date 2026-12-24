[← README](https://github.com/AlexGaming-dev/sweep-it/blob/main/README.md) · [Documentation](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md) · [Contributing](https://github.com/AlexGaming-dev/sweep-it/blob/main/CONTRIBUTING.md) · [Changelog](https://github.com/AlexGaming-dev/sweep-it/blob/main/CHANGELOG.md) · [Security](https://github.com/AlexGaming-dev/sweep-it/blob/main/SECURITY.md)
![Divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

# Changelog

![Keep a Changelog](https://img.shields.io/badge/changelog-Keep%20a%20Changelog-3F3F46?style=for-the-badge)
![Version 1.2.0](https://img.shields.io/badge/version-1.2.0-1E90C4?style=for-the-badge)
![Updated 2026.12.24](https://img.shields.io/badge/updated-2026.12.24-92F507?style=for-the-badge)

Notable changes to Sweep-It are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

> [!NOTE]
> Version `1.2.0` is the current package version and remains **pending review / unpublished**. The date badge records this changelog update, not a release date.

## [1.2.0] — Pending review

### Added

- **Dry run:** Preview planned file moves with `--dry-run` / `-d`.
- **Verbose output:** Inspect individual planned, moved, and skipped files with `--verbose` / `-v`.
- **Statistics:** Summarize top-level files by extension with `stats` or `--stats`.
- **JSON output:** Emit machine-readable sweep, undo, and statistics results with `--json`.
- **Interactive branding:** Add terminal help banners and an npm welcome message guarded for TTY and CI environments.
- **Release publishing:** Publish npmjs.org and NuGet.org packages, then publish copies to GitHub Packages when a GitHub Release is published.

### Changed

- **CLI output:** Group successful moves by destination folder and use consistent color, `NO_COLOR`, and spinner behavior across Node.js and .NET.
- **Documentation:** Refresh package, workflow, CLI, and community documentation.

### Fixed

- **Undo conflicts:** Preserve files at both paths, avoid overwrites, and retain unresolved recovery entries for retry.
- **Destination conflicts:** Skip files whose destination already exists instead of overwriting them.

### Security

- No security fixes are included in this pending review entry.

![Divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

© 2026 alexgamingdev. **alexgamingdev™** and its black-and-blue monogram logo are trademarks and intellectual property of Alexander Dennhoven.
