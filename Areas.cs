using System.Text.RegularExpressions;

public sealed class AreaField { public string Key { get; set; } = ""; public string Label { get; set; } = ""; public bool Multiline { get; set; } }
public sealed class Area { public string Key { get; set; } = ""; public string Name { get; set; } = ""; public List<AreaField> Fields { get; set; } = new(); }

public static class Areas
{
    public const string FileName = "areas.json";
    static readonly Regex KeyPattern = new("^[a-z0-9_]{1,40}$");

    public static List<Area> Load(JsonStore s) => s.ReadFile<List<Area>>(FileName) ?? Defaults();

    public static string? Problem(List<Area> areas)
    {
        if (areas.Count == 0) return "En az bir alan kalmalı.";
        if (areas.Any(a => string.IsNullOrWhiteSpace(a.Name) || !KeyPattern.IsMatch(a.Key))) return "Alan adı boş olamaz.";
        if (areas.Select(a => a.Key).Distinct().Count() != areas.Count) return "Aynı alan iki kez eklenmiş.";
        foreach (var a in areas)
        {
            if (a.Fields.Any(f => string.IsNullOrWhiteSpace(f.Label) || !KeyPattern.IsMatch(f.Key))) return $"\"{a.Name}\": bilgi adı boş olamaz.";
            if (a.Fields.Select(f => f.Key).Distinct().Count() != a.Fields.Count) return $"\"{a.Name}\": aynı bilgi iki kez eklenmiş.";
        }
        return null;
    }

    static AreaField F(string k, string l, bool m = false) => new() { Key = k, Label = l, Multiline = m };
    static List<Area> Defaults() => new()
    {
        new() { Key = "bo", Name = "BO", Fields = {
            F("universe", "Universe"), F("raporyolu", "Rapor yolu (klasör)"), F("cuid", "Rapor CUID / ID"),
            F("zamanlama", "Zamanlama ve dağıtım", true), F("promptlar", "Prompt'lar", true) } },
        new() { Key = "qlik", Name = "Qlik", Fields = {
            F("appid", "App ID"), F("stream", "Stream"), F("reload", "Reload task"),
            F("qvd", "QVD dosyaları", true), F("loadscript", "Load script notları", true) } },
        new() { Key = "diger", Name = "Diğer", Fields = {
            F("tur", "Tür (web, script, job, servis)"), F("teknoloji", "Teknoloji / dil"), F("kaynakkod", "Kaynak kodun yeri") } }
    };
}
