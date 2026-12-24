![Sweep-It hero banner](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/readme-banner.svg)

# Sweep-It

**Sort the clutter. Keep your flow.**

Organize files into type-based folders with precise filters, a simple config, and safe undo. Available as a Node.js CLI and a native .NET global tool.

**npm** `@alexgamingdev/sweep-it` · **NuGet** `alexgamingdev.SweepIt` · **Node.js** `18+` · **.NET** `8` · **License** `MIT` · **CI** [workflow](https://github.com/AlexGaming-dev/sweep-it/blob/main/.github/workflows/ci.yml)

GitHub Releases also publish `@alexgaming-dev/sweep-it` and `alexgamingdev.SweepIt` to GitHub Packages.

![Section divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

![Sweep-It CLI demo](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/demo.svg)

![Section divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

## Features

| | |
| --- | --- |
| **Preview safely** — Use `--dry-run` to inspect planned moves without touching files. | **Precise control** — Include or exclude extensions, names, and wildcard patterns. |
| **Useful summaries** — Group changes, inspect per-file details, or get extension statistics. | **Safe undo** — Restore the latest run with the Node.js or .NET 8 CLI. |

![Section divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

## Quickstart

Install either package:

```bash
# npm · Node.js 18+
npm install --global @alexgamingdev/sweep-it

# NuGet · .NET 8
dotnet tool install --global alexgamingdev.SweepIt
```

The npm package prints a compact welcome box only for interactive installs outside CI. NuGet tools do not run post-install scripts; the .NET CLI displays its help banner from `sweep-it --help` in a suitable terminal.

Run Sweep-It in the directory you want to organize:

```bash
sweep-it
```

Preview first, then organize and undo if needed:

```bash
sweep-it --only .pdf --exclude private-* --dry-run
sweep-it --only .pdf --exclude private-*
sweep-it --undo
```

![Section divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

## Configuration & reference

By default, Sweep-It reads `.sweep-it.json` from the current directory:

```json
{
  "only": [".pdf", ".png"],
  "exclude": ["private-*", ".txt"]
}
```

Command-line filters are combined with config filters. Exclusions take precedence over `only`.

| Option | Description |
| --- | --- |
| `--only <patterns>` | Move only matching extensions, names, or globs. Repeatable. |
| `--exclude <patterns>` | Skip matching extensions, names, or globs. Takes precedence. |
| `--config <file>`, `-c <file>` | Use another JSON config file. |
| `--no-config` | Ignore `.sweep-it.json`. |
| `--dry-run`, `-d` | Preview planned moves without changing files or writing undo history. |
| `--verbose`, `-v` | Show each moved, planned, or skipped file. |
| `--stats` or `stats` | Show counts and total size grouped by file extension. |
| `--json` | Write one machine-readable result to standard output. |
| `--no-color` | Disable color and spinner animation. |
| `--undo` | Reverse the latest successful sorting run. |
| `--help`, `-h` | Show command usage. |

Patterns are comma-separated. Examples: `.pdf`, `private-*`, `*.min.js`.
Colors and the Braille spinner are enabled only for an interactive terminal; `NO_COLOR`, `--no-color`, and redirected output disable them.

Use `sweep-it stats --json` for scriptable statistics. Sweep and undo JSON results include `command`, `version`, `durationMs`, `summary`, `groups`, `movedFiles`, `plannedFiles`, `skippedFiles`, and `conflicts`. Statistics include `totalFiles`, `totalBytes`, and `types` with per-extension `count` and `bytes`.

| Destination | Supported extensions |
| --- | --- |
| `Images` | `.jpg`, `.jpeg`, `.png`, `.gif`, `.svg` |
| `Documents` | `.pdf`, `.docx`, `.txt`, `.xlsx` |
| `Code` | `.js`, `.html`, `.css`, `.json`, `.py` |
| `Videos` | `.mp4`, `.mov`, `.avi` |

### Undo behavior

Sweep-It records the latest run in `.sweep-it-undo.json` in the target directory. If an original path is occupied, it preserves both files, reports the conflict, and retains the recovery record so you can retry after resolving it. The config and recovery files are never organized.

![Section divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

## Project links

| Resource | URL or name |
| --- | --- |
| Documentation | [Configuration, options, and behavior](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md) |
| Changelog | [Release notes](https://github.com/AlexGaming-dev/sweep-it/blob/main/CHANGELOG.md) |
| Contributing | [Contribution guide](https://github.com/AlexGaming-dev/sweep-it/blob/main/CONTRIBUTING.md) |
| Code of Conduct | [Community standards](https://github.com/AlexGaming-dev/sweep-it/blob/main/CODE_OF_CONDUCT.md) |
| Security | [Private vulnerability reporting](https://github.com/AlexGaming-dev/sweep-it/blob/main/SECURITY.md) |
| License | [MIT License](https://github.com/AlexGaming-dev/sweep-it/blob/main/LICENSE) |
| Website | [alexgaming.is-a.dev](https://alexgaming.is-a.dev) |
| Repository | [AlexGaming-dev/sweep-it](https://github.com/AlexGaming-dev/sweep-it) |

## About

![alexgamingdev profile logo](https://avatars.githubusercontent.com/u/261926466?s=160&u=d371ffa1b1c96b80b2914ce89ea825308398c5e3&v=4)

Alexander Dennhoven (`alexgamingdev`) is a software developer and content creator building great software and making tech easy to understand.

© 2026 alexgamingdev. **alexgamingdev™** and its black-and-blue monogram logo are trademarks and intellectual property of Alexander Dennhoven.
