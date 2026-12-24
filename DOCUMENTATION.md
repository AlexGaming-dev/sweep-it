[← README](https://github.com/AlexGaming-dev/sweep-it/blob/main/README.md) · [Documentation](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md) · [Contributing](https://github.com/AlexGaming-dev/sweep-it/blob/main/CONTRIBUTING.md) · [Changelog](https://github.com/AlexGaming-dev/sweep-it/blob/main/CHANGELOG.md) · [Security](https://github.com/AlexGaming-dev/sweep-it/blob/main/SECURITY.md)
![Divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

# Sweep-It documentation

![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-3F3F46?style=for-the-badge)
![.NET 8](https://img.shields.io/badge/.NET-8-92F507?style=for-the-badge)
![Version 1.2.0](https://img.shields.io/badge/version-1.2.0-1E90C4?style=for-the-badge)

## Contents

- [Quick start](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#quick-start)
- [Execution flow](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#execution-flow)
- [CLI reference](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#cli-reference)
- [Configuration](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#configuration)
- [File categories](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#file-categories)
- [Output and exit codes](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#output-and-exit-codes)
- [Edge cases and recovery](https://github.com/AlexGaming-dev/sweep-it/blob/main/DOCUMENTATION.md#edge-cases-and-recovery)

Sweep-It organizes supported files in the current working directory. Both the npm CLI and the .NET global tool use the same categories, filters, preview, statistics, JSON output, and undo workflow.

## Quick start

| Package | Requirements | Install |
| --- | --- | --- |
| npmjs.org: `@alexgamingdev/sweep-it` | Node.js 18+ | `npm install --global @alexgamingdev/sweep-it` |
| GitHub Packages npm: `@alexgaming-dev/sweep-it` | Node.js 18+ and registry authentication | Configure `@alexgaming-dev` to use `https://npm.pkg.github.com`, then install the package. |
| NuGet.org / GitHub Packages: `alexgamingdev.SweepIt` | .NET 8; GitHub registry authentication for GitHub Packages | `dotnet tool install --global alexgamingdev.SweepIt` (NuGet.org) |

When a GitHub Release is published, the [release workflow](https://github.com/AlexGaming-dev/sweep-it/blob/main/.github/workflows/release.yml) publishes to npmjs.org and NuGet.org using Trusted Publishing (OIDC), then publishes the GitHub Packages copies. No `NPM_TOKEN` or `NUGET_API_KEY` repository secrets are required. GitHub Packages uses `GITHUB_TOKEN`, with `GH_PACKAGES_TOKEN` as an optional override.

Run the command from the directory you want to organize:

```console
sweep-it --dry-run
sweep-it
sweep-it --undo
```

CI uses Node.js 20 and .NET 8 in the [CI workflow](https://github.com/AlexGaming-dev/sweep-it/blob/main/.github/workflows/ci.yml). The workflow runs `npm ci`, `npm test`, and `dotnet pack dotnet/SweepIt.Tool/SweepIt.Tool.csproj --configuration Release`.

## Execution flow

```mermaid
flowchart TD
    A[Scan top-level regular files] --> B[Ignore active config and undo history]
    B --> C{Supported type and filters match?}
    C -- No --> D[Report skipped file]
    C -- Yes --> E{Destination already exists?}
    E -- Yes --> D
    E -- No --> F{Dry run?}
    F -- Yes --> G[Report planned move; write no state]
    F -- No --> H[Write latest undo state]
    H --> I[Move file and collect conflicts]
    G --> J[Print summary or JSON]
    I --> J
    J --> K[Optional sweep-it --undo]
    K --> L[Restore free original paths; preserve conflicts]
```

> [!TIP]
> Start with `sweep-it --dry-run`. Add `--verbose` to inspect individual planned and skipped files before making changes.

## CLI reference

| Option | Alias / command | Behavior |
| --- | --- | --- |
| `--help` | `-h` | Show usage. In an interactive terminal with `NO_COLOR` unset, show the ASCII banner; below 65 columns, use a one-line header. |
| `--only <patterns>` | — | Select matching extensions, filenames, or globs. Repeatable; comma-separated values are accepted. |
| `--exclude <patterns>` | — | Skip matching extensions, filenames, or globs. Exclusions take precedence over `--only`. |
| `--config <file>` | `-c <file>` | Read filters from another JSON file. |
| `--no-config` | — | Ignore `.sweep-it.json`. |
| `--dry-run` | `-d` | Preview planned moves without moving files, creating destination folders, or writing undo history. |
| `--verbose` | `-v` | List each planned, moved, or skipped file. |
| `--stats` | `stats` | Count top-level regular files and total size grouped by extension; make no changes. |
| `--json` | — | Emit one JSON object to standard output without color or animation. |
| `--no-color` | — | Disable color and spinner animation. |
| `--undo` | — | Restore files from the latest run without overwriting original-path files. |

The `stats` command cannot be combined with filters, config options, `--dry-run`, `--verbose`, or `--undo`. `--undo` cannot be combined with filters, config options, or `--dry-run`; it can be combined with `--verbose`, `--json`, and `--no-color`.

## Configuration

Sweep-It reads `.sweep-it.json` from the current directory unless `--no-config` is set. The `only` and `exclude` properties are optional arrays of strings. Config and command-line filters are combined, with exclusions taking precedence.

| Property | Type | Effect |
| --- | --- | --- |
| `only` | Array of strings | Include matching file extensions, names, or globs. |
| `exclude` | Array of strings | Exclude matching files even if they match `only`. |

<details>
<summary>Advanced configuration and filter examples</summary>

```json
{
  "only": [".pdf", "*.xlsx", "invoice-*"],
  "exclude": ["private-*", "*.bak"]
}
```

Add command-line patterns to the config rules:

```console
sweep-it --config .sweep-it.json --only "*.2026.pdf" --exclude "private-*"
```

Patterns are case-insensitive. An extension pattern such as `.pdf` matches the extension; `*` and `?` are supported in filename patterns.

</details>

## File categories

Only regular files directly inside the current directory are considered. Nested directories are not traversed.

| Destination | Supported extensions |
| --- | --- |
| `Images` | `.jpg`, `.jpeg`, `.png`, `.gif`, `.svg` |
| `Documents` | `.pdf`, `.docx`, `.txt`, `.xlsx` |
| `Code` | `.js`, `.html`, `.css`, `.json`, `.py` |
| `Videos` | `.mp4`, `.mov`, `.avi` |

## Output and exit codes

| Mode | Output |
| --- | --- |
| Default | Compact move totals grouped by destination folder. |
| `--verbose` | Per-file planned, moved, skipped, and conflict details. |
| `--json` | One JSON object on stdout; error objects contain `command`, `version`, and `error`. |
| `stats` | Per-extension counts and sizes; JSON reports exact byte counts, terminal output formats totals in KB or MB. |

Sweep and undo JSON results include `command`, `version`, `dryRun`, `durationMs`, `summary`, `groups`, `movedFiles`, `plannedFiles`, `skippedFiles`, and `conflicts`. Each skipped entry has a reason such as `excluded`, `not-included`, `unsupported-type`, or `destination-exists`. Stats results include `totalFiles`, `totalBytes`, and `types` entries with `extension`, `count`, and `bytes`.

| Exit code | Meaning |
| --- | --- |
| `0` | Help displayed, statistics completed, preview completed, or operation completed without conflicts. |
| `1` | Invalid options/configuration, I/O failure, or one or more unresolved move/undo conflicts. |

Colors and the Braille spinner are limited to an interactive terminal. `NO_COLOR`, `--no-color`, JSON output, and redirected stdout disable them. The spinner appears while scanning and while organizing at least ten files.

## Edge cases and recovery

| Case | Behavior |
| --- | --- |
| Unsupported extension | The file is skipped. |
| File does not match `--only` | The file is skipped. |
| File matches `--exclude` | The file is skipped, even if it matches `--only`. |
| Destination already contains the filename | The source file is skipped; existing content is not overwritten. |
| Dry run | No files or directories are changed and no undo state is written. |
| Statistics | Counts regular top-level files, including config/history files; does not traverse nested folders or write state. |
| Original path occupied during undo | The conflicting files are preserved, the command exits with code `1`, and unresolved recovery entries remain for retry. |
| Later successful run | Replaces the previous undo history; only the latest run is recoverable. |

> [!IMPORTANT]
> Undo never overwrites a file that appeared at an original path after sorting. Resolve the conflict yourself, then retry `sweep-it --undo`; keep `.sweep-it-undo.json` until recovery is complete.

![Divider](https://raw.githubusercontent.com/AlexGaming-dev/sweep-it/main/assets/divider.svg)

© 2026 alexgamingdev. **alexgamingdev™** and its black-and-blue monogram logo are trademarks and intellectual property of Alexander Dennhoven.
