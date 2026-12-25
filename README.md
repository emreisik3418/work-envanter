# İş Envanteri

BO, Qlik ve diğer işlerin dokümanını tutan iç web uygulaması. .NET 8 ile yazıldı, dış paket kullanmaz, kayıtları JSON dosyalarında tutar.

> **Bu repoya yalnızca kod koyun.** `data` klasörü şirket sorgularını, sunucu adlarını ve kullanıcı hesaplarını içerir; repoya eklemeyin.

## Kopyala yapıştır ile kurulum

1. Sunucuda `C:\IsEnvanteri\kaynak` ve onun içinde `wwwroot` klasörünü oluşturun.
2. Aşağıdaki 11 dosyayı aynı ad ve klasörle oluşturun. GitHub'da dosyayı açıp sağ üstteki kopyalama düğmesini (Copy raw file) kullanın.
3. Dosyaları **UTF-8** olarak kaydedin, yoksa Türkçe karakterler bozulur. Not Defteri'nde kayıt türünü "Tüm dosyalar" seçin ki sonuna `.txt` eklenmesin.
4. Eksik kopyalama olmadığını satır sayılarıyla kontrol edin.

| Dosya | Satır |
|---|---|
| [`IsEnvanteri.csproj`](IsEnvanteri.csproj) | 15 |
| [`nuget.config`](nuget.config) | 3 |
| [`appsettings.json`](appsettings.json) | 7 |
| [`Program.cs`](Program.cs) | 202 |
| [`JsonStore.cs`](JsonStore.cs) | 162 |
| [`Users.cs`](Users.cs) | 79 |
| [`Areas.cs`](Areas.cs) | 38 |
| [`wwwroot/index.html`](wwwroot/index.html) | 15 |
| [`wwwroot/app.css`](wwwroot/app.css) | 127 |
| [`wwwroot/app.js`](wwwroot/app.js) | 367 |
| [`wwwroot/icon.svg`](wwwroot/icon.svg) | 1 |

5. `C:\IsEnvanteri\kaynak` içinde komut satırı açıp derleyin (internet gerekmez):

```
dotnet publish -c Release -o ..\uygulama
```

6. Çalıştırın:

```
cd ..\uygulama
dotnet IsEnvanteri.dll
```

7. **Sunucunun kendisinde** `http://localhost:5080` adresini açın ve ilk kullanıcıyı oluşturun. Bu hesap yönetici olur; güvenlik için bu adım yalnızca localhost'tan yapılabilir.
8. İkinci kişiyi Ayarlar sayfasından ekleyin.

## Ağdan erişim

### Seçenek 1: IIS (önerilen, sunucu yeniden başlayınca kendiliğinden açılır)

1. Sunucuya .NET 8 **Hosting Bundle** kurun. SDK tek başına IIS için yetmez.
2. IIS'te yeni bir site açın, fiziksel yol olarak `uygulama` klasörünü verin.
3. Application Pool için .NET CLR sürümünü "No Managed Code" seçin.
4. `uygulama` klasöründe `data` adlı bir klasör yoksa oluşturun ve havuz kullanıcısına (`IIS AppPool\<havuz adı>`) bu klasörde **Modify** yetkisi verin.
5. Mümkünse siteye HTTPS sertifikası bağlayın. HTTP'de şifreler ağda açık gider.

Aynı anda hem komut satırı hem IIS çalışmasın; ikisi aynı kayıtlara yazar.

### Seçenek 2: Doğrudan

`uygulama/appsettings.json` içinde `Urls` değerini `http://0.0.0.0:5080` yapın, güvenlik duvarında 5080 portunu yalnızca iç ağa açın. Pencere kapanınca uygulama da kapanır.

## Kayıtlar

`uygulama/data` altında durur. Yeri `appsettings.json` içindeki `DataPath` ile değişir; tam yol da yazılabilir (`"D:\\IsEnvanteriData"`).

| Klasör / dosya | İçerik |
|---|---|
| `apps` | Her uygulama için bir JSON |
| `tasks` | Her iş için bir JSON |
| `history` | Kayıtların eski sürümleri |
| `trash` | Silinenler |
| `backups` | Günlük zip, son 30 gün |
| `areas.json`, `users.json` | Alanlar ve kullanıcılar |
| `keys` | Oturum anahtarları |

- **Yedek:** `backups` aynı diskte durur. Bu klasörü düzenli olarak başka bir sunucuya da kopyalayın.
- **Yedekten dönme:** Uygulamayı durdurun, zip içindeki dosyaları `data` altına açın, yeniden başlatın.
- **Silineni geri alma:** `trash/apps-<kimlik>-<tarih>.json` dosyasını `apps/<kimlik>.json` adıyla geri taşıyın.
- **Yetki:** Kayıtlar şifrelenmez. `data` klasörünü yalnızca sizin ve uygulamanın okuyabilmesini sağlayın.
- **Şifremi unuttum:** Diğer yönetici Ayarlar'dan yeni şifre verir. Başka yönetici yoksa `users.json` dosyasını başka yere taşıyıp localhost'tan yeniden kurulum yapın.

## Güncelleme

`kaynak` klasöründe `dotnet publish -c Release -o ..\yeni` çalıştırın, uygulamayı durdurun, `yeni` içindekileri `uygulama` üstüne kopyalayın. **`data` klasörüne ve kendi `appsettings.json` dosyanıza dokunmayın.** Derleme internet gerektirmez.

Forma yeni bilgi eklemek için `wwwroot/app.js` başındaki `SECTIONS` listesine satır ekleyin. Alanlara özel bilgiler koda dokunmadan Ayarlar'dan eklenir.
