using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace SweepIt;

internal static class Program
{
    public static Task<int> Main(string[] args) => Task.FromResult(ProgramEntry.Run(args));
}

internal static class ProgramEntry
{
    private static readonly Dictionary<string, string[]> Folders = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Images"] = [".jpg", ".jpeg", ".png", ".gif", ".svg"],
        ["Documents"] = [".pdf", ".docx", ".txt", ".xlsx"],
        ["Code"] = [".js", ".html", ".css", ".json", ".py"],
        ["Videos"] = [".mp4", ".mov", ".avi"]
    };
    private static readonly string[] FolderNames = ["Images", "Documents", "Code", "Videos"];
    private static readonly string[] SpinnerFrames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    private static readonly Dictionary<string, string> SkipLabels = new()
    {
        ["excluded"] = "matched --exclude",
        ["not-included"] = "not matched by --only",
        ["unsupported-type"] = "unsupported file type",
        ["destination-exists"] = "destination already exists"
    };
    private static readonly Dictionary<string, string> ColorCodes = new()
    {
        ["cyan"] = "38;2;30;144;196",
        ["green"] = "38;2;146;245;7",
        ["yellow"] = "38;2;255;205;86",
        ["red"] = "38;2;248;113;113",
        ["grey"] = "38;2;154;156;154"
    };
    private static readonly string Version = typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "1.2.0";
    private const string DefaultConfigPath = ".sweep-it.json";
    private const string UndoFileName = ".sweep-it-undo.json";
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public static int Run(string[] args)
    {
        try
        {
            var options = ParseArgs(args);
            if (options.Help)
            {
                PrintHelp(options);
                return 0;
            }

            var targetDirectory = Directory.GetCurrentDirectory();
            if (options.Stats)
            {
                var stats = CollectStats(targetDirectory, options);
                PrintStatsResult(stats, options, targetDirectory);
                return 0;
            }
            if (options.Undo)
            {
                return Undo(targetDirectory, options);
            }

            return Sweep(targetDirectory, options);
        }
        catch (Exception exception)
        {
            if (args.Contains("--json", StringComparer.Ordinal))
            {
                Console.WriteLine(JsonSerializer.Serialize(new ErrorResult(ErrorCommand(args), Version, exception.Message), JsonOptions));
            }
            else
            {
                var colors = !args.Contains("--no-color", StringComparer.Ordinal)
                    && Environment.GetEnvironmentVariable("NO_COLOR") is null
                    && !Console.IsOutputRedirected;
                Console.Error.WriteLine($"{Paint("✖ Sweep failed:", "red", colors)} {exception.Message}");
            }
            return 1;
        }
    }

    private static int Sweep(string targetDirectory, Options options)
    {
        var stopwatch = Stopwatch.StartNew();
        var configPath = Path.GetFullPath(options.ConfigPath, targetDirectory);
        var configExists = options.UseConfig && File.Exists(configPath);
        if (options.UseConfig && options.ConfigWasSpecified && !configExists)
        {
            throw new FileNotFoundException($"Config file not found: {configPath}");
        }
        var config = configExists ? ReadConfig(configPath) : new FilterConfig([], []);
        var exclude = config.Exclude.Concat(options.Exclude).ToArray();
        var only = config.Only.Concat(options.Only).ToArray();
        var activeConfigPath = configExists ? configPath : null;

        string[] filePaths;
        using (var spinner = new ConsoleSpinner(IsAnimationEnabled(options), "Scanning directory..."))
        {
            filePaths = GetTopLevelFiles(targetDirectory);
        }

        var plannedFiles = new List<SweepFile>();
        var skippedFiles = new List<SkippedFile>();
        foreach (var filePath in filePaths)
        {
            var fileName = Path.GetFileName(filePath);
            if (fileName == UndoFileName
                || (activeConfigPath is not null && Path.GetFullPath(filePath).Equals(activeConfigPath, PathComparison)))
            {
                continue;
            }

            var extension = Path.GetExtension(fileName);
            var folder = FolderNames.FirstOrDefault(name => Folders[name].Contains(extension, StringComparer.OrdinalIgnoreCase));
            string? reason = null;
            if (folder is null)
            {
                reason = "unsupported-type";
            }
            else if (exclude.Any(pattern => MatchesPattern(fileName, pattern)))
            {
                reason = "excluded";
            }
            else if (only.Length > 0 && !only.Any(pattern => MatchesPattern(fileName, pattern)))
            {
                reason = "not-included";
            }

            if (reason is not null)
            {
                skippedFiles.Add(new SkippedFile(fileName, reason));
                continue;
            }

            var destination = RelativeDestination(folder!, fileName);
            if (PathExists(Path.Combine(targetDirectory, folder!, fileName)))
            {
                skippedFiles.Add(new SkippedFile(fileName, "destination-exists"));
                continue;
            }
            plannedFiles.Add(new SweepFile(fileName, destination, folder!));
        }

        var movedFiles = new List<SweepFile>();
        var conflicts = new List<FileConflict>();
        if (!options.DryRun && plannedFiles.Count > 0)
        {
            var historyPath = Path.Combine(targetDirectory, UndoFileName);
            if (File.Exists(historyPath))
            {
                var previousHistory = JsonSerializer.Deserialize<SweepHistory>(File.ReadAllText(historyPath), JsonOptions);
                if (previousHistory is null || previousHistory.Tool != "sweep-it"
                    || previousHistory.Version != 1 || previousHistory.Moves is null)
                {
                    throw new InvalidDataException($"Refusing to overwrite an unrecognized undo history file: {historyPath}");
                }
            }
            var moves = plannedFiles.Select(file => new SweepMove(file.File, file.Folder)).ToList();
            File.WriteAllText(historyPath, JsonSerializer.Serialize(new SweepHistory("sweep-it", 1, moves), JsonOptions));

            using var spinner = new ConsoleSpinner(
                IsAnimationEnabled(options) && plannedFiles.Count >= 10,
                $"Organizing {plannedFiles.Count} files...");
            foreach (var planned in plannedFiles)
            {
                try
                {
                    var destinationDirectory = Path.Combine(targetDirectory, planned.Folder);
                    Directory.CreateDirectory(destinationDirectory);
                    File.Move(Path.Combine(targetDirectory, planned.File), Path.Combine(destinationDirectory, planned.File));
                    movedFiles.Add(planned);
                }
                catch (IOException)
                {
                    conflicts.Add(new FileConflict(planned.File, planned.Destination, "move-failed"));
                }
                catch (UnauthorizedAccessException)
                {
                    conflicts.Add(new FileConflict(planned.File, planned.Destination, "move-failed"));
                }
            }
        }

        stopwatch.Stop();
        var result = new SweepResult(
            "sweep",
            Version,
            options.DryRun,
            ElapsedMilliseconds(stopwatch),
            new SweepSummary(plannedFiles.Count, movedFiles.Count, skippedFiles.Count, conflicts.Count),
            GroupFiles(options.DryRun ? plannedFiles : movedFiles),
            movedFiles.Select(file => new FileResult(file.File, file.Destination)).ToList(),
            plannedFiles.Select(file => new FileResult(file.File, file.Destination)).ToList(),
            skippedFiles,
            conflicts);
        PrintSweepResult(result, options, targetDirectory);
        return conflicts.Count > 0 ? 1 : 0;
    }

    private static int Undo(string targetDirectory, Options options)
    {
        var stopwatch = Stopwatch.StartNew();
        var historyPath = Path.Combine(targetDirectory, UndoFileName);
        if (!File.Exists(historyPath))
        {
            throw new FileNotFoundException($"No Sweep-It run to undo in: {targetDirectory}");
        }

        var history = JsonSerializer.Deserialize<SweepHistory>(File.ReadAllText(historyPath), JsonOptions);
        if (history is null || history.Tool != "sweep-it" || history.Version != 1 || history.Moves is null)
        {
            throw new InvalidDataException($"Invalid Sweep-It undo history: {historyPath}");
        }

        var movedFiles = new List<RestoredFile>();
        var skippedFiles = new List<SkippedFile>();
        var conflicts = new List<FileConflict>();
        foreach (var move in history.Moves)
        {
            if (move is null || string.IsNullOrEmpty(move.File) || Path.GetFileName(move.File) != move.File
                || move.Folder is null || !FolderNames.Contains(move.Folder, StringComparer.Ordinal))
            {
                throw new InvalidDataException($"Invalid Sweep-It undo history entry: {historyPath}");
            }

            var originalPath = Path.Combine(targetDirectory, move.File);
            var organizedPath = Path.Combine(targetDirectory, move.Folder, move.File);
            var originalExists = PathExists(originalPath);
            var organizedExists = PathExists(organizedPath);
            if (originalExists && !organizedExists)
            {
                skippedFiles.Add(new SkippedFile(move.File, "already-restored"));
                continue;
            }
            if (!originalExists && organizedExists)
            {
                try
                {
                    File.Move(organizedPath, originalPath);
                    movedFiles.Add(new RestoredFile(move.File, RelativeDestination(move.Folder, move.File), move.File));
                }
                catch (IOException)
                {
                    conflicts.Add(new FileConflict(move.File, move.File, "restore-failed"));
                }
                catch (UnauthorizedAccessException)
                {
                    conflicts.Add(new FileConflict(move.File, move.File, "restore-failed"));
                }
                continue;
            }
            conflicts.Add(new FileConflict(move.File, move.File, "path-conflict"));
        }

        if (conflicts.Count > 0)
        {
            var unresolvedMoves = conflicts
                .Select(conflict => history.Moves.First(move => move.File == conflict.File))
                .ToList();
            File.WriteAllText(historyPath, JsonSerializer.Serialize(new SweepHistory("sweep-it", 1, unresolvedMoves), JsonOptions));
        }
        else
        {
            File.Delete(historyPath);
        }

        stopwatch.Stop();
        var result = new UndoResult(
            "undo",
            Version,
            false,
            ElapsedMilliseconds(stopwatch),
            new SweepSummary(history.Moves.Count, movedFiles.Count, skippedFiles.Count, conflicts.Count),
            movedFiles.Count > 0 ? [new FileGroup("Restored", movedFiles.Count)] : [],
            movedFiles,
            [],
            skippedFiles,
            conflicts);
        PrintUndoResult(result, options, targetDirectory);
        if (conflicts.Count > 0 && !options.Json)
        {
            Console.Error.WriteLine($"Undo preserved conflicting files; resolve these conflicts and retry: {string.Join(", ", conflicts.Select(conflict => conflict.File))}");
        }
        return conflicts.Count > 0 ? 1 : 0;
    }

    private static StatsResult CollectStats(string targetDirectory, Options options)
    {
        var stopwatch = Stopwatch.StartNew();
        string[] filePaths;
        using (var spinner = new ConsoleSpinner(IsAnimationEnabled(options), "Scanning directory..."))
        {
            filePaths = GetTopLevelFiles(targetDirectory);
        }

        var types = filePaths
            .Select(filePath => new FileInfo(filePath))
            .GroupBy(file => string.IsNullOrEmpty(file.Extension) ? "(no extension)" : file.Extension.ToLowerInvariant())
            .Select(group => new FileTypeStats(group.Key, group.Count(), group.Sum(file => file.Length)))
            .OrderBy(type => type.Extension, StringComparer.Ordinal)
            .ToList();
        stopwatch.Stop();
        return new StatsResult(
            "stats",
            Version,
            ElapsedMilliseconds(stopwatch),
            filePaths.Length,
            types.Sum(type => type.Bytes),
            types);
    }

    private static Options ParseArgs(string[] args)
    {
        var options = new Options();
        var commandSelected = false;
        for (var index = 0; index < args.Length; index++)
        {
            var argument = args[index];
            if (argument is "--help" or "-h")
            {
                options.Help = true;
            }
            else if (argument == "--undo")
            {
                options.Undo = true;
            }
            else if (argument is "--dry-run" or "-d")
            {
                options.DryRun = true;
            }
            else if (argument is "--verbose" or "-v")
            {
                options.Verbose = true;
            }
            else if (argument == "--json")
            {
                options.Json = true;
            }
            else if (argument == "--no-color")
            {
                options.NoColor = true;
            }
            else if (argument is "--stats" or "stats")
            {
                if (commandSelected)
                {
                    throw new ArgumentException("The stats command can only be specified once.");
                }
                options.Stats = true;
                commandSelected = true;
            }
            else if (argument is "--exclude" or "--only")
            {
                var value = ReadValue(args, ref index, argument);
                var destination = argument == "--exclude" ? options.Exclude : options.Only;
                destination.AddRange(value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
            }
            else if (argument is "--config" or "-c")
            {
                options.ConfigPath = ReadValue(args, ref index, argument);
                options.ConfigWasSpecified = true;
            }
            else if (argument == "--no-config")
            {
                options.UseConfig = false;
            }
            else if (argument.StartsWith("-", StringComparison.Ordinal))
            {
                throw new ArgumentException($"Unknown option: {argument}");
            }
            else
            {
                throw new ArgumentException($"Unknown command: {argument}");
            }
        }

        var hasFilters = options.Exclude.Count > 0 || options.Only.Count > 0
            || options.ConfigWasSpecified || !options.UseConfig;
        if (options.Stats && (options.Undo || options.DryRun || options.Verbose || hasFilters))
        {
            throw new ArgumentException("The stats command cannot be combined with undo, dry-run, verbose, filters, or config options.");
        }
        if (options.Undo && (options.DryRun || hasFilters))
        {
            throw new ArgumentException("--undo cannot be combined with dry-run, filters, or config options.");
        }
        return options;
    }

    private static string ReadValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length || args[index].StartsWith("-", StringComparison.Ordinal))
        {
            throw new ArgumentException($"{option} requires a value.");
        }
        return args[index];
    }

    private static FilterConfig ReadConfig(string path)
    {
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        if (document.RootElement.ValueKind != JsonValueKind.Object)
        {
            throw new InvalidDataException("Sweep-It config must be a JSON object.");
        }
        return new FilterConfig(ReadPatterns(document.RootElement, "exclude"), ReadPatterns(document.RootElement, "only"));
    }

    private static string[] ReadPatterns(JsonElement config, string propertyName)
    {
        if (!config.TryGetProperty(propertyName, out var patterns))
        {
            return [];
        }
        if (patterns.ValueKind != JsonValueKind.Array
            || patterns.EnumerateArray().Any(pattern => pattern.ValueKind != JsonValueKind.String))
        {
            throw new InvalidDataException($"Config property \"{propertyName}\" must be an array of strings.");
        }
        return patterns.EnumerateArray().Select(pattern => pattern.GetString()!).ToArray();
    }

    private static bool MatchesPattern(string fileName, string pattern)
    {
        if (pattern.StartsWith(".", StringComparison.Ordinal) && !pattern.Contains('*') && !pattern.Contains('?'))
        {
            return Path.GetExtension(fileName).Equals(pattern, StringComparison.OrdinalIgnoreCase);
        }
        var expression = "^" + Regex.Escape(pattern).Replace("\\*", ".*").Replace("\\?", ".") + "$";
        return Regex.IsMatch(fileName, expression, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    }

    private static List<FileGroup> GroupFiles(IEnumerable<SweepFile> files) =>
        FolderNames
            .Select(folder => new FileGroup(folder, files.Count(file => file.Folder == folder)))
            .Where(group => group.Count > 0)
            .ToList();

    private static string[] GetTopLevelFiles(string targetDirectory) =>
        Directory.GetFiles(targetDirectory)
            .Where(filePath => (File.GetAttributes(filePath) & FileAttributes.ReparsePoint) == 0)
            .ToArray();

    private static bool PathExists(string path) => File.Exists(path) || Directory.Exists(path);

    private static long ElapsedMilliseconds(Stopwatch stopwatch) =>
        (long)Math.Round(stopwatch.Elapsed.TotalMilliseconds, MidpointRounding.AwayFromZero);

    private static void PrintSweepResult(SweepResult result, Options options, string targetDirectory)
    {
        if (options.Json)
        {
            Console.WriteLine(JsonSerializer.Serialize(result, JsonOptions));
            return;
        }

        var colors = IsColorEnabled(options);
        PrintHeader("", targetDirectory, colors);
        Console.WriteLine();
        if (result.DryRun)
        {
            Console.WriteLine(Paint("│ Preview only; no files were changed.", "yellow", colors));
        }

        var groups = result.Groups;
        var width = Math.Max(10, groups.Count == 0 ? 10 : groups.Max(group => group.Folder.Length));
        foreach (var group in groups)
        {
            var symbol = result.DryRun ? "·" : "✔";
            Console.WriteLine(Paint($"│ {symbol} {group.Folder.PadRight(width)} →  {Plural(group.Count)}", result.DryRun ? "cyan" : "green", colors));
        }
        foreach (var group in SkipLabels)
        {
            var count = result.SkippedFiles.Count(file => file.Reason == group.Key);
            if (count > 0)
            {
                Console.WriteLine(Paint($"│ · Skipped    →  {Plural(count)} ({group.Value})", "yellow", colors));
            }
        }
        if (result.Conflicts.Count > 0)
        {
            Console.WriteLine(Paint($"│ ▲ Conflicts   →  {Plural(result.Conflicts.Count)}", "red", colors));
        }

        if (options.Verbose)
        {
            IEnumerable<FileResult> detailFiles = result.DryRun ? result.PlannedFiles : result.MovedFiles;
            foreach (var file in detailFiles)
            {
                var action = result.DryRun ? "PREVIEW" : "MOVED";
                Console.WriteLine(Paint($"│ {action.PadRight(8)} {file.File} → {file.Destination}", "grey", colors));
            }
            foreach (var file in result.SkippedFiles)
            {
                Console.WriteLine(Paint($"│ SKIPPED  {file.File} · {SkipLabels.GetValueOrDefault(file.Reason, file.Reason)}", "grey", colors));
            }
            foreach (var file in result.Conflicts)
            {
                Console.WriteLine(Paint($"│ CONFLICT {file.File} · {file.Reason}", "yellow", colors));
            }
        }

        if (groups.Count == 0 && result.SkippedFiles.Count == 0 && result.Conflicts.Count == 0)
        {
            Console.WriteLine(Paint("│ No files matched the selected rules.", "grey", colors));
        }
        var doneLabel = result.DryRun ? "Preview complete" : result.Conflicts.Count > 0 ? "Finished with conflicts" : "Done";
        var undoHint = !result.DryRun && result.MovedFiles.Count > 0 ? " · Run `sweep-it --undo` to revert" : "";
        Console.WriteLine(Paint($"└ {doneLabel} in {result.DurationMs}ms{undoHint}", "grey", colors));
    }

    private static void PrintStatsResult(StatsResult result, Options options, string targetDirectory)
    {
        if (options.Json)
        {
            Console.WriteLine(JsonSerializer.Serialize(result, JsonOptions));
            return;
        }
        var colors = IsColorEnabled(options);
        PrintHeader("stats", targetDirectory, colors);
        Console.WriteLine(Paint("│ Extension            Files    Total size", "grey", colors));
        foreach (var type in result.Types)
        {
            Console.WriteLine($"│ {Paint(type.Extension.PadRight(20), "cyan", colors)} {type.Count.ToString().PadLeft(5)}    {Paint(FormatBytes(type.Bytes), "grey", colors)}");
        }
        Console.WriteLine(Paint($"└ {Plural(result.TotalFiles)} · {FormatBytes(result.TotalBytes)} · Done in {result.DurationMs}ms", "grey", colors));
    }

    private static void PrintUndoResult(UndoResult result, Options options, string targetDirectory)
    {
        if (options.Json)
        {
            Console.WriteLine(JsonSerializer.Serialize(result, JsonOptions));
            return;
        }
        var colors = IsColorEnabled(options);
        PrintHeader("undo", targetDirectory, colors);
        Console.WriteLine();
        if (result.MovedFiles.Count > 0)
        {
            Console.WriteLine(Paint($"│ ✔ Restored →  {Plural(result.MovedFiles.Count)}", "green", colors));
        }
        if (result.SkippedFiles.Count > 0)
        {
            Console.WriteLine(Paint($"│ · Already restored →  {Plural(result.SkippedFiles.Count)}", "grey", colors));
        }
        if (result.Conflicts.Count > 0)
        {
            Console.WriteLine(Paint($"│ ▲ Conflicts →  {Plural(result.Conflicts.Count)}", "yellow", colors));
        }
        if (options.Verbose)
        {
            foreach (var file in result.MovedFiles)
            {
                Console.WriteLine(Paint($"│ RESTORED {file.Source} → {file.Destination}", "grey", colors));
            }
            foreach (var file in result.Conflicts)
            {
                Console.WriteLine(Paint($"│ CONFLICT {file.File} · {file.Reason}", "yellow", colors));
            }
        }
        var status = result.Conflicts.Count > 0 ? "Undo stopped on conflicts" : "Undo complete";
        Console.WriteLine(Paint($"└ {status} in {result.DurationMs}ms", "grey", colors));
    }

    private static void PrintHeader(string title, string targetDirectory, bool colors) =>
        Console.WriteLine(Paint($"◆ sweep-it v{Version} · {PathLabel(targetDirectory)}{(title.Length > 0 ? $" · {title}" : "")}", "cyan", colors));

    private static void PrintHelp(Options options)
    {
        if (!Console.IsOutputRedirected && Environment.GetEnvironmentVariable("NO_COLOR") is null)
        {
            var colors = !options.NoColor && !options.Json;
            Console.WriteLine(Paint(GetHelpBanner(GetTerminalColumns()), "cyan", colors));
            Console.WriteLine();
        }
        Console.WriteLine("Usage:");
        Console.WriteLine("  sweep-it [options]");
        Console.WriteLine("  sweep-it stats [--json] [--no-color]");
        Console.WriteLine();
        Console.WriteLine("Options:");
        Console.WriteLine("  --only <patterns>       Include matching extensions, names, or globs");
        Console.WriteLine("  --exclude <patterns>    Skip matching extensions, names, or globs");
        Console.WriteLine("  --config, -c <file>     Read filters from a JSON config file");
        Console.WriteLine("  --no-config             Ignore .sweep-it.json");
        Console.WriteLine("  --dry-run, -d           Preview planned moves without changing files");
        Console.WriteLine("  --verbose, -v           Show each moved, planned, or skipped file");
        Console.WriteLine("  --stats                 Show file counts and total size by extension");
        Console.WriteLine("  stats                   Alias for --stats");
        Console.WriteLine("  --undo                  Restore files from the latest run");
        Console.WriteLine("  --json                  Write one machine-readable JSON result to stdout");
        Console.WriteLine("  --no-color              Disable colors and spinner animation");
        Console.WriteLine("  --help, -h              Show this help");
    }

    private static string GetHelpBanner(int columns)
    {
        if (columns < 65)
        {
            return $"◆ sweep-it v{Version}";
        }
        return "  +--------------------------+\n  |        SWEEP-IT          |\n  |    FILE ORGANIZER CLI    |\n  +--------------------------+";
    }

    private static int GetTerminalColumns()
    {
        try
        {
            return Console.WindowWidth;
        }
        catch (IOException)
        {
            return 0;
        }
        catch (PlatformNotSupportedException)
        {
            return 0;
        }
    }

    private static string ErrorCommand(string[] args) =>
        args.Contains("--stats", StringComparer.Ordinal) || args.Contains("stats", StringComparer.Ordinal)
            ? "stats"
            : args.Contains("--undo", StringComparer.Ordinal) ? "undo" : "sweep";

    private static string RelativeDestination(string folder, string file) => $"{folder}/{file}";

    private static string PathLabel(string targetDirectory)
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var relative = Path.GetRelativePath(home, targetDirectory);
        if (relative == ".")
        {
            return "~";
        }
        if (relative != ".." && !relative.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal)
            && !Path.IsPathRooted(relative))
        {
            return $"~/{relative.Replace(Path.DirectorySeparatorChar, '/')}";
        }
        return targetDirectory.Replace(Path.DirectorySeparatorChar, '/');
    }

    private static string Plural(int count, string singular = "file") => $"{count} {singular}{(count == 1 ? "" : "s")}";

    private static string FormatBytes(long bytes) =>
        bytes >= 1024 * 1024 ? $"{bytes / (1024d * 1024d):F1} MB" : $"{bytes / 1024d:F1} KB";

    private static bool IsColorEnabled(Options options) =>
        !options.Json && !options.NoColor && Environment.GetEnvironmentVariable("NO_COLOR") is null && !Console.IsOutputRedirected;

    private static bool IsAnimationEnabled(Options options) => IsColorEnabled(options);

    private static string Paint(string value, string color, bool enabled) =>
        enabled ? $"\u001b[{ColorCodes[color]}m{value}\u001b[0m" : value;

    private static StringComparison PathComparison =>
        OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    private sealed class ConsoleSpinner : IDisposable
    {
        private readonly Timer? _timer;
        private readonly object _sync = new();
        private readonly bool _enabled;
        private string _message;
        private int _frame;
        private bool _hasDrawn;

        public ConsoleSpinner(bool enabled, string message)
        {
            _enabled = enabled;
            _message = message;
            if (_enabled)
            {
                _timer = new Timer(Draw, null, 0, 80);
            }
        }

        public void Dispose()
        {
            _timer?.Dispose();
            lock (_sync)
            {
                if (_hasDrawn)
                {
                    Console.Write("\r\u001b[2K");
                }
            }
        }

        private void Draw(object? state)
        {
            lock (_sync)
            {
                Console.Write($"\r\u001b[2K{Paint($"{SpinnerFrames[_frame]} {_message}", "cyan", true)}");
                _frame = (_frame + 1) % SpinnerFrames.Length;
                _hasDrawn = true;
            }
        }
    }

    private sealed class Options
    {
        public List<string> Exclude { get; } = [];
        public List<string> Only { get; } = [];
        public string ConfigPath { get; set; } = DefaultConfigPath;
        public bool ConfigWasSpecified { get; set; }
        public bool UseConfig { get; set; } = true;
        public bool Help { get; set; }
        public bool Undo { get; set; }
        public bool DryRun { get; set; }
        public bool Verbose { get; set; }
        public bool Stats { get; set; }
        public bool Json { get; set; }
        public bool NoColor { get; set; }
    }

    private sealed record FilterConfig(string[] Exclude, string[] Only);
    private sealed record SweepMove(string File, string Folder);
    private sealed record SweepHistory(string Tool, int Version, List<SweepMove> Moves);
    private sealed record SweepFile(string File, string Destination, string Folder);
    private sealed record FileResult(string File, string Destination);
    private sealed record RestoredFile(string File, string Source, string Destination);
    private sealed record SkippedFile(string File, string Reason);
    private sealed record FileConflict(string File, string Destination, string Reason);
    private sealed record FileGroup(string Folder, int Count);
    private sealed record SweepSummary(int Planned, int Moved, int Skipped, int Conflicts);
    private sealed record SweepResult(
        string Command,
        string Version,
        bool DryRun,
        long DurationMs,
        SweepSummary Summary,
        List<FileGroup> Groups,
        List<FileResult> MovedFiles,
        List<FileResult> PlannedFiles,
        List<SkippedFile> SkippedFiles,
        List<FileConflict> Conflicts);
    private sealed record UndoResult(
        string Command,
        string Version,
        bool DryRun,
        long DurationMs,
        SweepSummary Summary,
        List<FileGroup> Groups,
        List<RestoredFile> MovedFiles,
        List<FileResult> PlannedFiles,
        List<SkippedFile> SkippedFiles,
        List<FileConflict> Conflicts);
    private sealed record FileTypeStats(string Extension, int Count, long Bytes);
    private sealed record StatsResult(string Command, string Version, long DurationMs, int TotalFiles, long TotalBytes, List<FileTypeStats> Types);
    private sealed record ErrorResult(string Command, string Version, string Error);
}
