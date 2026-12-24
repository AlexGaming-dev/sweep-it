#!/usr/bin/env node

const fs = require('fs-extra');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const version = require('../package.json').version;
const folders = {
    Images: ['.jpg', '.jpeg', '.png', '.gif', '.svg'],
    Documents: ['.pdf', '.docx', '.txt', '.xlsx'],
    Code: ['.js', '.html', '.css', '.json', '.py'],
    Videos: ['.mp4', '.mov', '.avi']
};
const folderNames = Object.keys(folders);
const defaultConfigPath = '.sweep-it.json';
const undoFileName = '.sweep-it-undo.json';
const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const colorCodes = {
    cyan: '38;2;30;144;196',
    green: '38;2;146;245;7',
    yellow: '38;2;255;205;86',
    red: '38;2;248;113;113',
    grey: '38;2;154;156;154'
};
const skipLabels = {
    excluded: 'matched --exclude',
    'not-included': 'not matched by --only',
    'unsupported-type': 'unsupported file type',
    'destination-exists': 'destination already exists'
};

function parseArgs(args) {
    const options = {
        exclude: [],
        only: [],
        configPath: defaultConfigPath,
        configWasSpecified: false,
        useConfig: true,
        undo: false,
        dryRun: false,
        verbose: false,
        stats: false,
        json: false,
        noColor: false,
        help: false
    };
    let commandSelected = false;

    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if (arg === '--undo') {
            options.undo = true;
        } else if (arg === '--dry-run' || arg === '-d') {
            options.dryRun = true;
        } else if (arg === '--verbose' || arg === '-v') {
            options.verbose = true;
        } else if (arg === '--json') {
            options.json = true;
        } else if (arg === '--no-color') {
            options.noColor = true;
        } else if (arg === '--stats' || arg === 'stats') {
            if (commandSelected) {
                throw new Error('The stats command can only be specified once.');
            }
            options.stats = true;
            commandSelected = true;
        } else if (arg === '--exclude' || arg === '--only') {
            const value = args[++index];
            if (!value || value.startsWith('-')) {
                throw new Error(`${arg} requires one or more filename patterns or extensions.`);
            }
            options[arg === '--exclude' ? 'exclude' : 'only'].push(
                ...value.split(',').map((pattern) => pattern.trim()).filter(Boolean)
            );
        } else if (arg === '--config' || arg === '-c') {
            options.configPath = args[++index];
            if (!options.configPath || options.configPath.startsWith('-')) {
                throw new Error(`${arg} requires a JSON file path.`);
            }
            options.configWasSpecified = true;
        } else if (arg === '--no-config') {
            options.useConfig = false;
        } else if (arg.startsWith('-')) {
            throw new Error(`Unknown option: ${arg}`);
        } else {
            throw new Error(`Unknown command: ${arg}`);
        }
    }

    const hasFilters = options.exclude.length > 0 || options.only.length > 0
        || options.configWasSpecified || !options.useConfig;
    if (options.stats && (options.undo || options.dryRun || options.verbose || hasFilters)) {
        throw new Error('The stats command cannot be combined with undo, dry-run, verbose, filters, or config options.');
    }
    if (options.undo && (options.dryRun || hasFilters)) {
        throw new Error('--undo cannot be combined with dry-run, filters, or config options.');
    }

    return options;
}

function matchesPattern(fileName, pattern) {
    const normalizedPattern = pattern.toLowerCase();
    if (normalizedPattern.startsWith('.') && !/[*?]/.test(normalizedPattern)) {
        return path.extname(fileName).toLowerCase() === normalizedPattern;
    }

    const escaped = normalizedPattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const expression = new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
    return expression.test(fileName);
}

function readConfig(configPath) {
    const config = fs.readJsonSync(configPath);
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new Error('Sweep-It config must be a JSON object.');
    }

    for (const key of ['exclude', 'only']) {
        if (config[key] !== undefined
            && (!Array.isArray(config[key]) || config[key].some((pattern) => typeof pattern !== 'string'))) {
            throw new Error(`Config property "${key}" must be an array of strings.`);
        }
    }
    return config;
}

function isColorEnabled(options) {
    return !options.json && !options.noColor && process.env.NO_COLOR === undefined && Boolean(process.stdout.isTTY);
}

function isAnimationEnabled(options) {
    return isColorEnabled(options);
}

function paint(text, color, enabled) {
    if (!enabled) {
        return text;
    }
    return `\u001b[${colorCodes[color]}m${text}\u001b[0m`;
}

function createSpinner(enabled, initialMessage) {
    if (!enabled) {
        return { update() {}, stop() {} };
    }

    let frame = 0;
    let message = initialMessage;
    let hasDrawn = false;
    const timer = setInterval(() => {
        process.stdout.write(`\r\u001b[2K${paint(`${spinnerFrames[frame]} ${message}`, 'cyan', true)}`);
        frame = (frame + 1) % spinnerFrames.length;
        hasDrawn = true;
    }, 80);
    timer.unref();

    return {
        update(nextMessage) {
            message = nextMessage;
        },
        stop() {
            clearInterval(timer);
            if (hasDrawn) {
                process.stdout.write('\r\u001b[2K');
            }
        }
    };
}

function pathLabel(targetDir) {
    const home = os.homedir();
    const relative = path.relative(home, targetDir);
    if (!relative) {
        return '~';
    }
    if (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
        return `~/${relative.split(path.sep).join('/')}`;
    }
    return targetDir.split(path.sep).join('/');
}

function relativeDestination(folder, file) {
    return `${folder}/${file}`;
}

function groupFiles(files) {
    return folderNames
        .map((folder) => ({ folder, count: files.filter((file) => file.folder === folder).length }))
        .filter((group) => group.count > 0);
}

function groupByReason(files) {
    return Object.keys(skipLabels)
        .map((reason) => ({
            reason,
            label: skipLabels[reason],
            count: files.filter((file) => file.reason === reason).length
        }))
        .filter((group) => group.count > 0);
}

function plural(count, singular = 'file') {
    return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function printHeader(title, cwd, colors) {
    console.log(paint(`◆ sweep-it v${version} · ${pathLabel(cwd)}${title ? ` · ${title}` : ''}`, 'cyan', colors));
}

function printSweepResult(result, options, cwd) {
    if (options.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
        return;
    }

    const colors = isColorEnabled(options);
    printHeader('', cwd, colors);
    console.log('');

    if (result.dryRun) {
        console.log(paint('│ Preview only; no files were changed.', 'yellow', colors));
    }

    const groupedFiles = result.dryRun ? result.plannedFiles : result.movedFiles;
    const groups = groupFiles(groupedFiles);
    const width = Math.max(10, ...groups.map((group) => group.folder.length));
    for (const group of groups) {
        const symbol = result.dryRun ? '·' : '✔';
        const line = `│ ${symbol} ${group.folder.padEnd(width)} →  ${plural(group.count)}`;
        console.log(paint(line, result.dryRun ? 'cyan' : 'green', colors));
    }

    for (const group of groupByReason(result.skippedFiles)) {
        console.log(paint(`│ · Skipped    →  ${plural(group.count)} (${group.label})`, 'yellow', colors));
    }
    if (result.conflicts.length > 0) {
        console.log(paint(`│ ▲ Conflicts   →  ${plural(result.conflicts.length)}`, 'red', colors));
    }

    if (options.verbose) {
        for (const file of result.dryRun ? result.plannedFiles : result.movedFiles) {
            const action = result.dryRun ? 'PREVIEW' : 'MOVED';
            const destination = result.dryRun ? file.destination : file.destination;
            console.log(paint(`│ ${action.padEnd(8)} ${file.file} → ${destination}`, 'grey', colors));
        }
        for (const file of result.skippedFiles) {
            console.log(paint(`│ SKIPPED  ${file.file} · ${skipLabels[file.reason]}`, 'grey', colors));
        }
        for (const file of result.conflicts) {
            console.log(paint(`│ CONFLICT ${file.file} · ${file.reason}`, 'yellow', colors));
        }
    }

    if (groups.length === 0 && result.skippedFiles.length === 0 && result.conflicts.length === 0) {
        console.log(paint('│ No files matched the selected rules.', 'grey', colors));
    }

    const doneLabel = result.dryRun ? 'Preview complete' : result.conflicts.length > 0 ? 'Finished with conflicts' : 'Done';
    const undoHint = !result.dryRun && result.movedFiles.length > 0 ? ' · Run `sweep-it --undo` to revert' : '';
    console.log(paint(`└ ${doneLabel} in ${result.durationMs}ms${undoHint}`, 'grey', colors));
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${(bytes / 1024).toFixed(1)} KB`;
}

function printStatsResult(result, options, cwd) {
    if (options.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
        return;
    }

    const colors = isColorEnabled(options);
    printHeader('stats', cwd, colors);
    console.log(paint('│ Extension            Files    Total size', 'grey', colors));
    for (const type of result.types) {
        console.log(`│ ${paint(type.extension.padEnd(20), 'cyan', colors)} ${String(type.count).padStart(5)}    ${paint(formatBytes(type.bytes), 'grey', colors)}`);
    }
    console.log(paint(`└ ${plural(result.totalFiles)} · ${formatBytes(result.totalBytes)} · Done in ${result.durationMs}ms`, 'grey', colors));
}

function printUndoResult(result, options, cwd) {
    if (options.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
        return;
    }

    const colors = isColorEnabled(options);
    printHeader('undo', cwd, colors);
    console.log('');
    if (result.movedFiles.length > 0) {
        console.log(paint(`│ ✔ Restored →  ${plural(result.movedFiles.length)}`, 'green', colors));
    }
    if (result.skippedFiles.length > 0) {
        console.log(paint(`│ · Already restored →  ${plural(result.skippedFiles.length)}`, 'grey', colors));
    }
    if (result.conflicts.length > 0) {
        console.log(paint(`│ ▲ Conflicts →  ${plural(result.conflicts.length)}`, 'yellow', colors));
    }
    if (options.verbose) {
        for (const file of result.movedFiles) {
            console.log(paint(`│ RESTORED ${file.source} → ${file.destination}`, 'grey', colors));
        }
        for (const file of result.conflicts) {
            console.log(paint(`│ CONFLICT ${file.file} · ${file.reason}`, 'yellow', colors));
        }
    }
    const status = result.conflicts.length > 0 ? 'Undo stopped on conflicts' : 'Undo complete';
    console.log(paint(`└ ${status} in ${result.durationMs}ms`, 'grey', colors));
}

function getHelpBanner(columns) {
    if (!Number.isInteger(columns) || columns < 65) {
        return `◆ sweep-it v${version}`;
    }
    return `  +--------------------------+
  |        SWEEP-IT          |
  |    FILE ORGANIZER CLI    |
  +--------------------------+`;
}

function printHelp(options) {
    if (process.stdout.isTTY && process.env.NO_COLOR === undefined) {
        const banner = getHelpBanner(process.stdout.columns);
        console.log(paint(banner, 'cyan', !options.noColor && !options.json));
        console.log('');
    }
    console.log(`Usage:
  sweep-it [options]
  sweep-it stats [--json] [--no-color]

Options:
  --only <patterns>       Include matching extensions, names, or globs
  --exclude <patterns>    Skip matching extensions, names, or globs
  --config, -c <file>     Read filters from a JSON config file
  --no-config             Ignore .sweep-it.json
  --dry-run, -d           Preview planned moves without changing files
  --verbose, -v           Show each moved, planned, or skipped file
  --stats                 Show file counts and total size by extension
  stats                   Alias for --stats
  --undo                  Restore files from the latest run
  --json                  Write one machine-readable JSON result to stdout
  --no-color              Disable colors and spinner animation
  --help, -h              Show this help`);
}

async function collectStats(targetDir, options) {
    const started = performance.now();
    const spinner = createSpinner(isAnimationEnabled(options), 'Scanning directory...');
    try {
        const entries = await fs.readdir(targetDir, { withFileTypes: true });
        const files = entries.filter((entry) => entry.isFile());
        spinner.update(`Analyzing ${files.length} files...`);
        const details = await Promise.all(files.map(async (entry) => ({
            extension: path.extname(entry.name).toLowerCase() || '(no extension)',
            bytes: (await fs.stat(path.join(targetDir, entry.name))).size
        })));
        const byExtension = new Map();
        for (const file of details) {
            const current = byExtension.get(file.extension) || { extension: file.extension, count: 0, bytes: 0 };
            current.count += 1;
            current.bytes += file.bytes;
            byExtension.set(file.extension, current);
        }
        const types = [...byExtension.values()].sort((left, right) => left.extension.localeCompare(right.extension));
        return {
            command: 'stats',
            version,
            durationMs: Math.round(performance.now() - started),
            totalFiles: details.length,
            totalBytes: details.reduce((total, file) => total + file.bytes, 0),
            types
        };
    } finally {
        spinner.stop();
    }
}

async function runSweep(options, targetDir) {
    const started = performance.now();
    const configPath = path.resolve(targetDir, options.configPath);
    let config = {};
    if (options.useConfig) {
        if (options.configWasSpecified && !await fs.pathExists(configPath)) {
            throw new Error(`Config file not found: ${configPath}`);
        }
        if (await fs.pathExists(configPath)) {
            config = readConfig(configPath);
        }
    }

    const exclude = [...(config.exclude || []), ...options.exclude];
    const only = [...(config.only || []), ...options.only];
    const configFilePath = options.useConfig && await fs.pathExists(configPath)
        ? path.resolve(configPath)
        : null;

    const scanSpinner = createSpinner(isAnimationEnabled(options), 'Scanning directory...');
    let entries;
    try {
        entries = await fs.readdir(targetDir, { withFileTypes: true });
    } finally {
        scanSpinner.stop();
    }

    const plannedFiles = [];
    const skippedFiles = [];
    for (const entry of entries) {
        if (!entry.isFile()) {
            continue;
        }
        const file = entry.name;
        const sourcePath = path.join(targetDir, file);
        if (file === undoFileName || (configFilePath && path.resolve(sourcePath) === configFilePath)) {
            continue;
        }

        const extension = path.extname(file).toLowerCase();
        const folder = folderNames.find((name) => folders[name].includes(extension));
        let reason;
        if (!folder) {
            reason = 'unsupported-type';
        } else if (exclude.some((pattern) => matchesPattern(file, pattern))) {
            reason = 'excluded';
        } else if (only.length > 0 && !only.some((pattern) => matchesPattern(file, pattern))) {
            reason = 'not-included';
        }

        if (reason) {
            skippedFiles.push({ file, reason });
            continue;
        }

        const destination = relativeDestination(folder, file);
        if (await fs.pathExists(path.join(targetDir, folder, file))) {
            skippedFiles.push({ file, reason: 'destination-exists' });
            continue;
        }
        plannedFiles.push({ file, folder, destination });
    }

    let movedFiles = [];
    const conflicts = [];
    if (!options.dryRun && plannedFiles.length > 0) {
        const historyPath = path.join(targetDir, undoFileName);
        if (await fs.pathExists(historyPath)) {
            const previousHistory = await fs.readJson(historyPath);
            if (!previousHistory || previousHistory.tool !== 'sweep-it'
                || previousHistory.version !== 1 || !Array.isArray(previousHistory.moves)) {
                throw new Error(`Refusing to overwrite an unrecognized undo history file: ${historyPath}`);
            }
        }
        await fs.writeJson(historyPath, {
            tool: 'sweep-it',
            version: 1,
            moves: plannedFiles.map(({ file, folder }) => ({ file, folder }))
        }, { spaces: 2 });

        const moveSpinner = createSpinner(
            isAnimationEnabled(options) && plannedFiles.length >= 10,
            `Organizing ${plannedFiles.length} files...`
        );
        try {
            for (const planned of plannedFiles) {
                try {
                    const destinationDir = path.join(targetDir, planned.folder);
                    await fs.ensureDir(destinationDir);
                    await fs.move(path.join(targetDir, planned.file), path.join(destinationDir, planned.file), { overwrite: false });
                    movedFiles.push(planned);
                } catch (error) {
                    conflicts.push({ file: planned.file, destination: planned.destination, reason: 'move-failed' });
                }
            }
        } finally {
            moveSpinner.stop();
        }
    }

    const result = {
        command: 'sweep',
        version,
        dryRun: options.dryRun,
        durationMs: Math.round(performance.now() - started),
        summary: {
            planned: plannedFiles.length,
            moved: movedFiles.length,
            skipped: skippedFiles.length,
            conflicts: conflicts.length
        },
        groups: groupFiles(options.dryRun ? plannedFiles : movedFiles),
        movedFiles: movedFiles.map(({ file, destination }) => ({ file, destination })),
        plannedFiles: plannedFiles.map(({ file, destination }) => ({ file, destination })),
        skippedFiles,
        conflicts
    };

    printSweepResult(result, options, targetDir);
    return { ...result, exitCode: conflicts.length > 0 ? 1 : 0 };
}

async function undoSweep(targetDir, options) {
    const started = performance.now();
    const historyPath = path.join(targetDir, undoFileName);
    if (!await fs.pathExists(historyPath)) {
        throw new Error(`No Sweep-It run to undo in: ${targetDir}`);
    }

    const history = await fs.readJson(historyPath);
    if (!history || history.tool !== 'sweep-it' || history.version !== 1 || !Array.isArray(history.moves)) {
        throw new Error(`Invalid Sweep-It undo history: ${historyPath}`);
    }

    const movedFiles = [];
    const skippedFiles = [];
    const conflicts = [];
    for (const move of history.moves) {
        if (!move || typeof move.file !== 'string' || path.basename(move.file) !== move.file
            || typeof move.folder !== 'string' || !Object.prototype.hasOwnProperty.call(folders, move.folder)) {
            throw new Error(`Invalid Sweep-It undo history entry: ${historyPath}`);
        }
        const sourcePath = path.join(targetDir, move.file);
        const organizedPath = path.join(targetDir, move.folder, move.file);
        const sourceExists = await fs.pathExists(sourcePath);
        const organizedExists = await fs.pathExists(organizedPath);
        if (sourceExists && !organizedExists) {
            skippedFiles.push({ file: move.file, reason: 'already-restored' });
            continue;
        }
        if (!sourceExists && organizedExists) {
            try {
                await fs.move(organizedPath, sourcePath, { overwrite: false });
                movedFiles.push({
                    file: move.file,
                    source: relativeDestination(move.folder, move.file),
                    destination: move.file
                });
            } catch (error) {
                conflicts.push({ file: move.file, destination: move.file, reason: 'restore-failed' });
            }
            continue;
        }
        conflicts.push({ file: move.file, destination: move.file, reason: 'path-conflict' });
    }

    if (conflicts.length > 0) {
        await fs.writeJson(historyPath, {
            tool: 'sweep-it',
            version: 1,
            moves: conflicts.map(({ file }) => history.moves.find((move) => move.file === file))
        }, { spaces: 2 });
    } else {
        await fs.remove(historyPath);
    }

    const result = {
        command: 'undo',
        version,
        dryRun: false,
        durationMs: Math.round(performance.now() - started),
        summary: { planned: history.moves.length, moved: movedFiles.length, skipped: skippedFiles.length, conflicts: conflicts.length },
        groups: movedFiles.length > 0 ? [{ folder: 'Restored', count: movedFiles.length }] : [],
        movedFiles,
        plannedFiles: [],
        skippedFiles,
        conflicts
    };
    printUndoResult(result, options, targetDir);
    if (conflicts.length > 0 && !options.json) {
        process.stderr.write(`Undo preserved conflicting files; resolve these conflicts and retry: ${conflicts.map((file) => file.file).join(', ')}\n`);
    }
    return { ...result, exitCode: conflicts.length > 0 ? 1 : 0 };
}

async function sweep(args = process.argv.slice(2)) {
    const options = parseArgs(args);
    if (options.help) {
        printHelp(options);
        return { exitCode: 0 };
    }

    const targetDir = process.cwd();
    if (options.stats) {
        const result = await collectStats(targetDir, options);
        printStatsResult(result, options, targetDir);
        return { ...result, exitCode: 0 };
    }
    if (options.undo) {
        return undoSweep(targetDir, options);
    }
    return runSweep(options, targetDir);
}

function errorCommand(args) {
    if (args.includes('--stats') || args.includes('stats')) {
        return 'stats';
    }
    return args.includes('--undo') ? 'undo' : 'sweep';
}

if (require.main === module) {
    const args = process.argv.slice(2);
    sweep(args).then((result) => {
        if (result && result.exitCode) {
            process.exitCode = result.exitCode;
        }
    }).catch((error) => {
        if (args.includes('--json')) {
            process.stdout.write(`${JSON.stringify({
                command: errorCommand(args),
                version,
                error: error.message
            })}\n`);
        } else {
            const colors = args.includes('--no-color') === false
                && process.env.NO_COLOR === undefined
                && Boolean(process.stdout.isTTY);
            process.stderr.write(`${paint('✖ Sweep failed:', 'red', colors)} ${error.message}\n`);
        }
        process.exitCode = 1;
    });
}

module.exports = {
    matchesPattern,
    parseArgs,
    readConfig,
    sweep,
    undoSweep,
    collectStats,
    getHelpBanner
};
