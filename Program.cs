using System.Net;
using System.Security.Claims;
using System.Text.Json.Nodes;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;

var b = WebApplication.CreateBuilder(args);
b.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 5 * 1024 * 1024);
b.Services.AddSingleton<JsonStore>();
b.Services.AddSingleton<Users>();
b.Services.AddHostedService<BackupWorker>();
b.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Encoder = JsonStore.Json.Encoder);

var dataRoot = Path.GetFullPath(Path.Combine(b.Environment.ContentRootPath, b.Configuration["DataPath"] ?? "data"));
b.Services.AddDataProtection().SetApplicationName("IsEnvanteri")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataRoot, "keys")));

b.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "isenvanteri";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.ExpireTimeSpan = TimeSpan.FromHours(12);
    o.SlidingExpiration = true;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
    o.Events.OnValidatePrincipal = c =>
    {
        // Silinen kullanıcı veya değişen şifre açık oturumu hemen kapatır.
        var u = c.HttpContext.RequestServices.GetRequiredService<Users>().Find(c.Principal?.Identity?.Name);
        if (u is null || u.Stamp != c.Principal!.FindFirstValue("stamp")) c.RejectPrincipal();
        return Task.CompletedTask;
    };
});
b.Services.AddAuthorization(o => o.AddPolicy("admin", p => p.RequireRole("admin")));
b.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("login", c => RateLimitPartition.GetFixedWindowLimiter(
        c.Connection.RemoteIpAddress?.ToString() ?? "-",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
});

var app = b.Build();

app.Use((c, next) =>
{
    c.Response.Headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'";
    c.Response.Headers["X-Content-Type-Options"] = "nosniff";
    c.Response.Headers["Cache-Control"] = "no-cache";
    return next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

static IResult Bad(string m, int code = 400) => Results.Json(new { error = m }, statusCode: code);
static bool Local(HttpContext c) => c.Connection.RemoteIpAddress is null || IPAddress.IsLoopback(c.Connection.RemoteIpAddress);
static string Who(HttpContext c) => c.User.FindFirstValue("display") ?? c.User.Identity?.Name ?? "?";
static string Text(JsonObject o, string k) => o[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s.Trim() : "";
static Task SignIn(HttpContext c, User u)
{
    var claims = new List<Claim> { new(ClaimTypes.Name, u.Username), new("display", u.DisplayName), new("stamp", u.Stamp) };
    if (u.IsAdmin) claims.Add(new(ClaimTypes.Role, "admin"));
    return c.SignInAsync(new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)),
        new AuthenticationProperties { IsPersistent = true });
}

// Not: Tüm yazma işlemleri POST. IIS'teki WebDAV modülü PUT/DELETE isteklerini engelleyebiliyor.
var open = app.MapGroup("/api");
open.MapGet("/session", (HttpContext c, Users users) => Results.Json(new
{
    needsSetup = users.All().Count == 0,
    canSetup = Local(c),
    user = c.User.Identity?.IsAuthenticated == true
        ? new { username = c.User.Identity.Name, displayName = Who(c), isAdmin = c.User.IsInRole("admin") } : null
}));
open.MapPost("/setup", async (HttpContext c, Users users, Credentials r) =>
{
    if (!Local(c)) return Bad("İlk kullanıcı yalnızca sunucunun kendisinden (localhost) oluşturulabilir.", 403);
    if (Users.Problem(r.Username, r.Password) is { } p) return Bad(p);
    if (!users.Add(r.Username!, r.DisplayName, r.Password!, admin: true, onlyIfFirst: true)) return Bad("Kurulum daha önce yapılmış.", 409);
    await SignIn(c, users.Find(r.Username)!);
    return Results.Ok();
}).RequireRateLimiting("login");
open.MapPost("/login", async (HttpContext c, Users users, Credentials r) =>
{
    if (users.Check(r.Username, r.Password) is not { } u) return Bad("Kullanıcı adı veya şifre hatalı.", 401);
    await SignIn(c, u);
    return Results.Ok();
}).RequireRateLimiting("login");
open.MapPost("/logout", async (HttpContext c) => { await c.SignOutAsync(); return Results.Ok(); });

var api = app.MapGroup("/api").RequireAuthorization();

api.MapGet("/all", (JsonStore s, Users users) =>
{
    var (apps, b1) = s.List("apps");
    var (tasks, b2) = s.List("tasks");
    return Results.Json(new { apps, tasks, areas = Areas.Load(s), broken = b1.Concat(b2),
        users = users.All().Select(u => new { u.Username, u.DisplayName, u.IsAdmin }) }, JsonStore.Json);
});

// --- Uygulamalar ---
string? AppProblem(JsonObject o, JsonStore s) =>
    Text(o, "name") is "" ? "Uygulama adı zorunlu."
    : Text(o, "name").Length > 200 ? "Uygulama adı en fazla 200 karakter olabilir."
    : Areas.Load(s).All(a => a.Key != Text(o, "area")) ? "Geçerli bir alan seçin." : null;

api.MapPost("/apps", (HttpContext c, JsonStore s, JsonObject o) =>
{
    if (AppProblem(o, s) is { } p) return Bad(p);
    o["changes"] = new JsonArray();
    return Results.Json(s.Create("apps", o, Who(c)), JsonStore.Json);
});
api.MapPost("/apps/{id}", (HttpContext c, JsonStore s, string id, JsonObject o) => s.Locked(() =>
{
    if (s.Get("apps", id) is not { } cur) return Bad("Kayıt bulunamadı.", 404);
    if (AppProblem(o, s) is { } p) return Bad(p);
    if (JsonStore.VersionOf(o) != JsonStore.VersionOf(cur))
        return Bad($"Siz düzenlerken {Text(cur, "updatedBy")} bu kaydı değiştirdi. Yazdıklarınız ekranda duruyor; kopyalayıp sayfayı yenileyin.", 409);
    o["changes"] = cur["changes"]?.DeepClone() ?? new JsonArray(); // geçmiş yalnızca /changes ile büyür
    return Results.Json(s.Replace("apps", cur, o, Who(c)), JsonStore.Json);
}));
api.MapPost("/apps/{id}/changes", (HttpContext c, JsonStore s, string id, JsonObject r) => s.Locked(() =>
{
    if (s.Get("apps", id) is not { } cur) return Bad("Kayıt bulunamadı.", 404);
    if (Text(r, "what") is "") return Bad("Ne değiştiğini yazın.");
    if (!DateOnly.TryParseExact(Text(r, "date"), "yyyy-MM-dd", out _)) return Bad("Geçerli bir tarih seçin.");
    var next = cur.DeepClone().AsObject();
    if (next["changes"] is not JsonArray list) next["changes"] = list = new JsonArray();
    list.Add(new JsonObject { ["date"] = Text(r, "date"), ["who"] = Who(c), ["what"] = Text(r, "what"),
        ["why"] = Text(r, "why"), ["release"] = Text(r, "release"), ["at"] = DateTimeOffset.Now.ToString("o") });
    return Results.Json(s.Replace("apps", cur, next, Who(c)), JsonStore.Json);
}));
api.MapGet("/apps/{id}/history", (JsonStore s, string id) => Results.Json(s.History(id), JsonStore.Json));
api.MapPost("/apps/{id}/delete", (JsonStore s, string id) => s.Locked(() =>
{
    if (s.Get("apps", id) is null) return Bad("Kayıt bulunamadı.", 404);
    s.Trash("apps", id);
    return Results.Ok();
}));

// --- İş takibi ---
string? TaskProblem(JsonObject o) =>
    Text(o, "title") is "" ? "İş başlığı zorunlu."
    : Text(o, "status") is not ("bekliyor" or "devam" or "bitti") ? "Geçerli bir durum seçin." : null;
api.MapPost("/tasks", (HttpContext c, JsonStore s, JsonObject o) =>
    TaskProblem(o) is { } p ? Bad(p) : Results.Json(s.Create("tasks", o, Who(c)), JsonStore.Json));
api.MapPost("/tasks/{id}", (HttpContext c, JsonStore s, string id, JsonObject o) => s.Locked(() =>
{
    if (s.Get("tasks", id) is not { } cur) return Bad("İş bulunamadı.", 404);
    if (TaskProblem(o) is { } p) return Bad(p);
    if (JsonStore.VersionOf(o) != JsonStore.VersionOf(cur)) return Bad($"{Text(cur, "updatedBy")} bu işi az önce değiştirdi. Sayfayı yenileyin.", 409);
    return Results.Json(s.Replace("tasks", cur, o, Who(c)), JsonStore.Json);
}));
api.MapPost("/tasks/{id}/delete", (JsonStore s, string id) => s.Locked(() =>
{
    if (s.Get("tasks", id) is null) return Bad("İş bulunamadı.", 404);
    s.Trash("tasks", id);
    return Results.Ok();
}));

// --- Kullanıcılar ve alanlar ---
api.MapPost("/password", async (HttpContext c, Users users, PasswordChange r) =>
{
    if (users.Check(c.User.Identity!.Name, r.Current) is null) return Bad("Mevcut şifre hatalı.");
    if (Users.PasswordProblem(r.Next) is { } p) return Bad(p);
    await SignIn(c, users.ChangePassword(c.User.Identity.Name!, r.Next!)!);
    return Results.Ok();
}).RequireRateLimiting("login");

var admin = app.MapGroup("/api").RequireAuthorization("admin");
admin.MapPost("/users", (Users users, Credentials r) =>
    Users.Problem(r.Username, r.Password) is { } p ? Bad(p)
    : users.Add(r.Username!, r.DisplayName, r.Password!, r.IsAdmin) ? Results.Ok() : Bad("Bu kullanıcı adı zaten var.", 409));
admin.MapPost("/users/{name}/password", (Users users, string name, Credentials r) =>
    Users.PasswordProblem(r.Password) is { } p ? Bad(p)
    : users.ChangePassword(name, r.Password!) is null ? Bad("Kullanıcı bulunamadı.", 404) : Results.Ok());
admin.MapPost("/users/{name}/delete", (HttpContext c, Users users, string name) =>
    string.Equals(name, c.User.Identity!.Name, StringComparison.OrdinalIgnoreCase) ? Bad("Kendi hesabınızı silemezsiniz.")
    : users.Remove(name) ? Results.Ok() : Bad("Kullanıcı bulunamadı.", 404));
admin.MapPost("/areas", (JsonStore s, List<Area> areas) => s.Locked(() =>
{
    if (Areas.Problem(areas) is { } p) return Bad(p);
    var used = s.List("apps").Items.Select(a => Text(a, "area")).ToHashSet();
    var gone = Areas.Load(s).FirstOrDefault(a => used.Contains(a.Key) && areas.All(n => n.Key != a.Key));
    if (gone is not null) return Bad($"\"{gone.Name}\" alanında kayıtlı uygulama var; önce onları taşıyın.", 409);
    s.WriteFile(Areas.FileName, areas);
    return Results.Ok();
}));

app.Run();

record Credentials(string? Username, string? Password, string? DisplayName, bool IsAdmin = false);
record PasswordChange(string? Current, string? Next);
