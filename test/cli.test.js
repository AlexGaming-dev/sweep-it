const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { getHelpBanner } = require('../bin/index');
const { showWelcome } = require('../bin/postinstall');
const { test } = require('node:test');

const cli = path.resolve(__dirname, '../bin/index.js');

function run(args, cwd, env = {}) {
    return spawnSync(process.execPath, [cli, ...args], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ...env }
    });
}

function createFiles(root, names) {
    for (const name of names) {
        fs.writeFileSync(path.join(root, name), name);
    }
}

test('only moves selected types and honors excluded filenames', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf', 'private-report.pdf', 'photo.png']);

    const result = run(['--only', '.pdf', '--exclude', 'private-*'], root);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(path.join(root, 'Documents', 'report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'private-report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'photo.png')), true);
});

test('loads config filters and combines them with CLI filters', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, '.sweep-it.json'), JSON.stringify({ exclude: ['private-*'] }));
    createFiles(root, ['public.pdf', 'private-report.pdf', 'notes.txt']);

    const result = run(['--only', '.pdf'], root);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(path.join(root, 'Documents', 'public.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'private-report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'notes.txt')), true);
    assert.equal(fs.existsSync(path.join(root, '.sweep-it.json')), true);
});

test('undo returns moved files to their original locations', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf', 'photo.png']);

    const sweepResult = run([], root);
    assert.equal(sweepResult.status, 0, sweepResult.stderr);
    assert.equal(fs.existsSync(path.join(root, 'Documents', 'report.pdf')), true);

    const undoResult = run(['--undo'], root);

    assert.equal(undoResult.status, 0, undoResult.stderr);
    assert.equal(fs.existsSync(path.join(root, 'report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'photo.png')), true);
    assert.equal(fs.existsSync(path.join(root, 'Documents', 'report.pdf')), false);
    assert.equal(fs.existsSync(path.join(root, '.sweep-it-undo.json')), false);
});

test('undo does not overwrite files created at the original path', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf']);
    assert.equal(run([], root).status, 0);
    fs.writeFileSync(path.join(root, 'report.pdf'), 'new file');

    const result = run(['--undo'], root);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /preserved conflicting files/);
    assert.equal(fs.readFileSync(path.join(root, 'report.pdf'), 'utf8'), 'new file');
    assert.equal(fs.existsSync(path.join(root, 'Documents', 'report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, '.sweep-it-undo.json')), true);
});

test('dry-run JSON previews moves without changing files or writing undo history', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf', 'private-report.pdf']);

    const result = run(['--only', '.pdf', '--exclude', 'private-*', '--dry-run', '--json'], root);

    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.command, 'sweep');
    assert.equal(output.dryRun, true);
    assert.deepEqual(output.plannedFiles, [{ file: 'report.pdf', destination: 'Documents/report.pdf' }]);
    assert.deepEqual(output.movedFiles, []);
    assert.equal(output.skippedFiles[0].reason, 'excluded');
    assert.equal(fs.existsSync(path.join(root, 'report.pdf')), true);
    assert.equal(fs.existsSync(path.join(root, 'Documents')), false);
    assert.equal(fs.existsSync(path.join(root, '.sweep-it-undo.json')), false);
});

test('stats reports file counts and byte totals without changing the directory', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, 'report.pdf'), '12345');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'abc');

    const result = run(['stats', '--json'], root);

    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.command, 'stats');
    assert.equal(output.totalFiles, 2);
    assert.equal(output.totalBytes, 8);
    assert.deepEqual(output.types.map(({ extension, count, bytes }) => ({ extension, count, bytes })), [
        { extension: '.pdf', count: 1, bytes: 5 },
        { extension: '.txt', count: 1, bytes: 3 }
    ]);
    assert.equal(fs.existsSync(path.join(root, '.sweep-it-undo.json')), false);
});

test('verbose output lists moved and skipped files without colors under NO_COLOR', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf', 'private-report.pdf', 'notes.txt']);

    const result = run(['--only', '.pdf', '--exclude', 'private-*', '-v'], root, { NO_COLOR: '' });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /MOVED\s+report\.pdf → Documents\/report\.pdf/);
    assert.match(result.stdout, /SKIPPED\s+private-report\.pdf · matched --exclude/);
    assert.match(result.stdout, /SKIPPED\s+notes\.txt · not matched by --only/);
    assert.doesNotMatch(result.stdout, /\u001b\[/);
});

test('JSON errors are emitted as a single JSON result on stdout', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));

    const result = run(['--json', '--config', 'missing.json'], root);

    assert.equal(result.status, 1);
    assert.equal(result.stderr, '');
    assert.match(JSON.parse(result.stdout).error, /Config file not found/);
});

test('short aliases and the --stats flag work', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createFiles(root, ['report.pdf']);

    const dryRun = run(['-d', '--json'], root);
    const stats = run(['--stats', '--json'], root);

    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.equal(JSON.parse(dryRun.stdout).dryRun, true);
    assert.equal(stats.status, 0, stats.stderr);
    assert.equal(JSON.parse(stats.stdout).command, 'stats');
});

test('help includes the ASCII product banner and the current options', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-it-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));

    const result = run(['--help'], root, { NO_COLOR: '' });

    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /SWEEP-IT/);
    assert.match(result.stdout, /--dry-run, -d/);
    assert.doesNotMatch(result.stdout, /\u001b\[/);
});

test('help banner adapts to narrow terminal widths', () => {
    assert.equal(getHelpBanner(64), '◆ sweep-it v1.2.0');
    assert.match(getHelpBanner(65), /\+--------------------------\+/);
});

test('postinstall welcome is limited to interactive non-CI installs', () => {
    let output = '';
    const terminal = { isTTY: true, write: (value) => { output += value; } };

    assert.equal(showWelcome({}, terminal), true);
    assert.match(output, /Sweep-It v1\.2\.0/);
    assert.equal(showWelcome({ CI: 'true' }, terminal), false);
    assert.equal(showWelcome({}, { isTTY: false, write: () => assert.fail('must not write') }), false);
});
