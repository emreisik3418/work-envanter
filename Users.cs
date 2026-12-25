using System.Security.Cryptography;

public sealed class User
{
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public bool IsAdmin { get; set; }
    public string Salt { get; set; } = "";
    public string Hash { get; set; } = "";
    /// <summary>Şifre değişince yenilenir; eski oturumlar düşer.</summary>
    public string Stamp { get; set; } = "";
}

public sealed class Users(JsonStore store)
{
    const string FileName = "users.json";
    const int Rounds = 210_000;

    public List<User> All() => store.ReadFile<List<User>>(FileName) ?? new();
    public User? Find(string? name) => All().FirstOrDefault(u => Same(u.Username, name));
    static bool Same(string a, string? b) => string.Equals(a, b?.Trim(), StringComparison.OrdinalIgnoreCase);

    static string Derive(string password, string salt) => Convert.ToBase64String(
        Rfc2898DeriveBytes.Pbkdf2(password, Convert.FromBase64String(salt), Rounds, HashAlgorithmName.SHA512, 32));

    static void SetPassword(User u, string password)
    {
        u.Salt = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
        u.Hash = Derive(password, u.Salt);
        u.Stamp = Guid.NewGuid().ToString("N");
    }

    public User? Check(string? name, string? password)
    {
        var u = Find(name);
        // Kullanıcı yoksa da aynı süre harcanır; ad tahmini zorlaşır.
        var hash = Derive(password ?? "", u?.Salt ?? Convert.ToBase64String(new byte[16]));
        return u is not null && CryptographicOperations.FixedTimeEquals(
            Convert.FromBase64String(hash), Convert.FromBase64String(u.Hash)) ? u : null;
    }

    public static string? Problem(string? username, string? password)
    {
        if (username is null || !System.Text.RegularExpressions.Regex.IsMatch(username.Trim(), "^[A-Za-z0-9._-]{2,40}$"))
            return "Kullanıcı adı 2-40 karakter olmalı; harf (Türkçe karakter olmadan), rakam, nokta, tire kullanın.";
        return PasswordProblem(password);
    }
    public static string? PasswordProblem(string? p) => (p?.Length ?? 0) < 10 ? "Şifre en az 10 karakter olmalı." : null;

    public bool Add(string username, string? display, string password, bool admin, bool onlyIfFirst = false) => store.Locked(() =>
    {
        var all = All();
        if ((onlyIfFirst && all.Count > 0) || all.Any(u => Same(u.Username, username))) return false;
        var n = new User { Username = username.Trim(), IsAdmin = admin,
            DisplayName = string.IsNullOrWhiteSpace(display) ? username.Trim() : display.Trim() };
        SetPassword(n, password);
        all.Add(n);
        store.WriteFile(FileName, all);
        return true;
    });

    public User? ChangePassword(string username, string password) => store.Locked(() =>
    {
        var all = All();
        var u = all.FirstOrDefault(x => Same(x.Username, username));
        if (u is null) return null;
        SetPassword(u, password);
        store.WriteFile(FileName, all);
        return u;
    });

    public bool Remove(string username) => store.Locked(() =>
    {
        var all = All();
        if (all.RemoveAll(x => Same(x.Username, username)) == 0) return false;
        store.WriteFile(FileName, all);
        return true;
    });
}
