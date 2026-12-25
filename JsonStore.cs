using System.IO.Compression;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

/// <summary>Her kaydı ayrı bir JSON dosyasında tutar. Dosyalar her istekte okunur, elle düzeltme hemen yansır.</summary>
public sealed class JsonStore
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    static readonly Regex IdPattern = new("^[a-f0-9]{12}$", RegexOptions.Compiled);
    readonly object _gate = new();
    readonly ILogger<JsonStore> _log;
    readonly int _backupDays;
    public string Root { get; }

    public JsonStore(IConfiguration cfg, IWebHostEnvironment env, ILogger<JsonStore> log)
    {
        _log = log;
        _backupDays = Math.Max(1, cfg.GetValue("BackupDays", 30));
        Root = Path.GetFullPath(Path.Combine(env.ContentRootPath, cfg["DataPath"] ?? "data"));
        foreach (var d in new[] { "apps", "tasks", "history", "trash", "backups", "keys" })
            Directory.CreateDirectory(Path.Combine(Root, d));
    }

    public static bool ValidId(string id) => IdPattern.IsMatch(id);
    public static string NewId() => Guid.NewGuid().ToString("N")[..12];
    string FileOf(string kind, string id) => Path.Combine(Root, kind, id + ".json");

    public T Locked<T>(Func<T> work) { lock (_gate) return work(); }

    // Önce geçici dosyaya yazılır: elektrik kesilse bile yarım dosya kalmaz.
    static void WriteAtomic(string path, string text)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write))
        {
            using (var sw = new StreamWriter(fs, leaveOpen: true)) sw.Write(text);
            fs.Flush(true);
        }
        File.Move(tmp, path, overwrite: true);
    }

    public (List<JsonObject> Items, List<string> Broken) List(string kind) => Locked(() =>
    {
        var items = new List<JsonObject>();
        var broken = new List<string>();
        foreach (var f in Directory.EnumerateFiles(Path.Combine(Root, kind), "*.json"))
        {
            try
            {
                var o = JsonNode.Parse(File.ReadAllText(f))!.AsObject();
                // Dosya adı esas alınır; elle kopyalanan dosyada kimlik karışmaz.
                o["id"] = Path.GetFileNameWithoutExtension(f);
                items.Add(o);
            }
            catch (Exception ex)
            {
                _log.LogError(ex, "Okunamayan kayıt: {File}", f);
                broken.Add(kind + "/" + Path.GetFileName(f));
            }
        }
        return (items, broken);
    });

    public JsonObject? Get(string kind, string id) => Locked(() =>
        ValidId(id) && File.Exists(FileOf(kind, id)) ? JsonNode.Parse(File.ReadAllText(FileOf(kind, id)))!.AsObject() : null);

    public JsonObject Create(string kind, JsonObject o, string user) => Locked(() =>
    {
        var id = NewId();
        var now = DateTimeOffset.Now.ToString("o");
        o["id"] = id; o["version"] = 1;
        o["createdAt"] = now; o["createdBy"] = user;
        o["updatedAt"] = now; o["updatedBy"] = user;
        WriteAtomic(FileOf(kind, id), o.ToJsonString(Json));
        return o;
    });

    /// <summary>Eski sürümü history altına koyar, sonra yenisini yazar.</summary>
    public JsonObject Replace(string kind, JsonObject current, JsonObject next, string user) => Locked(() =>
    {
        var id = (string)current["id"]!;
        var v = VersionOf(current);
        WriteAtomic(Path.Combine(Root, "history", id, $"{v:D5}.json"), current.ToJsonString(Json));
        next["id"] = id; next["version"] = v + 1;
        next["createdAt"] = current["createdAt"]?.DeepClone();
        next["createdBy"] = current["createdBy"]?.DeepClone();
        next["updatedAt"] = DateTimeOffset.Now.ToString("o"); next["updatedBy"] = user;
        WriteAtomic(FileOf(kind, id), next.ToJsonString(Json));
        return next;
    });

    public static int VersionOf(JsonObject o) =>
        o["version"] is JsonValue v && v.TryGetValue<int>(out var n) ? n : 0;

    public void Trash(string kind, string id) => Locked(() =>
    {
        File.Move(FileOf(kind, id), Path.Combine(Root, "trash", $"{kind}-{id}-{DateTime.Now:yyyyMMddHHmmss}.json"), true);
        return 0;
    });

    public List<JsonObject> History(string id) => Locked(() =>
    {
        var dir = Path.Combine(Root, "history", id);
        if (!ValidId(id) || !Directory.Exists(dir)) return new List<JsonObject>();
        return Directory.EnumerateFiles(dir, "*.json").OrderByDescending(f => f)
            .Select(f => JsonNode.Parse(File.ReadAllText(f))!.AsObject()).ToList();
    });

    public T? ReadFile<T>(string name) => Locked(() =>
    {
        var p = Path.Combine(Root, name);
        return File.Exists(p) ? JsonSerializer.Deserialize<T>(File.ReadAllText(p), Json) : default;
    });

    public void WriteFile<T>(string name, T value) => Locked(() =>
    {
        WriteAtomic(Path.Combine(Root, name), JsonSerializer.Serialize(value, Json));
        return 0;
    });

    public void BackupIfDue() => Locked(() =>
    {
        var dir = Path.Combine(Root, "backups");
        var target = Path.Combine(dir, $"{DateTime.Now:yyyy-MM-dd}.zip");
        if (File.Exists(target)) return 0;
        var tmp = target + ".tmp";
        File.Delete(tmp);
        using (var zip = ZipFile.Open(tmp, ZipArchiveMode.Create))
        {
            foreach (var f in Directory.EnumerateFiles(Root, "*.json"))
                zip.CreateEntryFromFile(f, Path.GetFileName(f));
            foreach (var kind in new[] { "apps", "tasks" })
                foreach (var f in Directory.EnumerateFiles(Path.Combine(Root, kind), "*.json"))
                    zip.CreateEntryFromFile(f, kind + "/" + Path.GetFileName(f));
        }
        File.Move(tmp, target, true);
        foreach (var old in Directory.EnumerateFiles(dir, "????-??-??.zip").OrderByDescending(f => f).Skip(_backupDays))
            File.Delete(old);
        return 0;
    });
}

public sealed class BackupWorker(JsonStore store, ILogger<BackupWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try { store.BackupIfDue(); }
            catch (Exception ex) { log.LogError(ex, "Yedek alınamadı"); }
            await Task.Delay(TimeSpan.FromMinutes(30), stop).ContinueWith(_ => { });
        }
    }
}
