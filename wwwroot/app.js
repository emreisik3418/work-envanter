"use strict";
/* ---------- Kayıt yapısı: yeni bilgi eklemek için buraya satır ekleyin ---------- */
const STATUS = { aktif: "Aktif", test: "Test", pasif: "Pasif" };
const CRIT = { yuksek: "Yüksek", orta: "Orta", dusuk: "Düşük" };
const TASK = { bekliyor: "Bekliyor", devam: "Devam ediyor", bitti: "Tamamlandı" };
const SECTIONS = [
  { title: "Amaç", fields: [
    { k: "purpose", l: "Ne için kullanılıyor?", m: 3, need: 1 },
    { k: "logic", l: "İşin mantığı", m: 5, need: 1, hint: "Veri nereden gelir, hangi adımlardan geçer, ne üretir?" },
    { k: "rules", l: "Hesaplama kuralları ve istisnalar", m: 3 } ] },
  { title: "Kullanıcılar", fields: [
    { k: "departments", l: "Kullanan birimler / kişiler", need: 1 },
    { k: "requester", l: "Talep sahibi" },
    { k: "permissions", l: "Yetkiler", m: 2 } ] },
  { title: "Veri", queries: true, fields: [
    { k: "sourceDb", l: "Kaynak veritabanı", need: 1 },
    { k: "tables", l: "Tablolar", m: 3, hint: "Her satıra bir tablo" } ] },
  { area: true },
  { title: "Teknik", fields: [
    { k: "server", l: "Sunucu", need: 1 }, { k: "url", l: "Adres (URL)" },
    { k: "path", l: "Dosya yolu" }, { k: "schedule", l: "Çalışma zamanı" },
    { k: "dependencies", l: "Bağımlılıklar", m: 2, hint: "Durursa bunu da durduran işler, servisler, dosyalar" } ] },
  { title: "Deployment ve bakım", fields: [
    { k: "deploySteps", l: "Deployment adımları", m: 5, need: 1 },
    { k: "rollback", l: "Geri alma adımları", m: 3, need: 1 },
    { k: "issues", l: "Sık hatalar ve çözümleri", m: 3 },
    { k: "secretPlace", l: "Şifrelerin saklandığı yer", hint: "Şifrenin kendisini yazmayın" } ] },
];
const HEAD = [{ k: "owner", l: "Sorumlu", need: 1 }, { k: "backup", l: "Yedek kişi", need: 1 }];
const COLORS = ["#2566a8", "#2f8a57", "#c07a16", "#7b4fa3", "#b8443f", "#4a7480"];

/* ---------- Yardımcılar ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v === false || v == null ? "" : esc(v);
/* Şablona giren her değer kaçışlanır; HTML yalnızca h`` sonucuysa geçer. */
const h = (s, ...v) => new Raw(s.reduce((a, t, i) => a + part(v[i - 1]) + t));
const fold = s => String(s ?? "").toLocaleLowerCase("tr").replace(/[ıçğöşü]/g, c => ({ ı: "i", ç: "c", ğ: "g", ö: "o", ş: "s", ü: "u" })[c]);
const day = s => { if (!s) return ""; const d = new Date(s.length === 10 ? s + "T00:00" : s); return isNaN(d) ? s : d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" }); };
const stamp = s => s ? day(s) + " " + new Date(s).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "";
const today = () => new Date().toLocaleDateString("sv-SE");
const byName = (a, b) => a.name.localeCompare(b.name, "tr");
const newest = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
let toastTimer;
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove("on"), 3500); }

async function call(path, body) {
  let r;
  try {
    r = await fetch("api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin."); }
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { }
  if (r.ok) return data;
  if (r.status === 401 && S.user) throw new Error("Oturumunuz kapandı. Yazdıklarınızı kopyalayın, sonra sayfayı yenileyip tekrar girin.");
  if (r.status === 429) throw new Error("Çok fazla deneme yapıldı. Bir dakika sonra tekrar deneyin.");
  throw new Error(data?.error || `İşlem tamamlanamadı (hata ${r.status}).`);
}

/* ---------- Durum ---------- */
const S = { user: null, apps: [], tasks: [], areas: [], users: [], broken: [], filter: { q: "", status: "", owner: "" }, tasksDone: false };
let dirty = false, lastHash = location.hash;
async function load() { Object.assign(S, await call("all")); S.apps.sort(byName); }
const areaOf = k => S.areas.find(a => a.key === k) || { key: k, name: k || "Alansız", fields: [] };
const color = k => COLORS[Math.max(0, S.areas.findIndex(a => a.key === k)) % COLORS.length];
const appOf = id => S.apps.find(a => a.id === id);
const go = x => { dirty = false; if (location.hash === x) render(); else location.hash = x; };

const NEED = [...HEAD, ...SECTIONS.flatMap(s => s.fields || [])].filter(f => f.need);
const missing = a => [...NEED.filter(f => !String(a[f.k] ?? "").trim()).map(f => f.l), ...(a.queries?.some(q => q.sql?.trim()) ? [] : ["Sorgular"])];
const percent = a => Math.round(100 * (1 - missing(a).length / (NEED.length + 1)));
const hay = a => fold([a.name, areaOf(a.area).name, ...HEAD.map(f => a[f.k]), ...SECTIONS.flatMap(s => s.fields || []).map(f => a[f.k]),
  ...Object.values(a.extra || {}), ...(a.queries || []).flatMap(q => [q.title, q.db, q.description, q.sql])].join("\n"));

const areaTag = k => h`<span class="areatag"><i class="dot" style="background:${color(k)}"></i>${areaOf(k).name}</span>`;
const meter = a => h`<span class="meter" title="${missing(a).length ? "Eksik: " + missing(a).join(", ") : "Tüm temel bilgiler dolu"}"><i><b style="width:${percent(a)}%"></b></i>%${percent(a)}</span>`;
const options = (o, sel, empty) => h`${empty != null && h`<option value="">${empty}</option>`}${Object.entries(o).map(([k, l]) => h`<option value="${k}" ${k === sel ? new Raw("selected") : ""}>${l}</option>`)}`;

/* ---------- Çerçeve ---------- */
function shell(body, cur) {
  const nav = (href, label, n) => h`<a class="nav" href="${href}" ${href === cur ? new Raw('aria-current="page"') : ""}>${label}${n != null && h`<span>${n}</span>`}</a>`;
  $("#root").innerHTML = h`<div class="shell"><nav class="side" aria-label="Ana menü">
    <a class="brand" href="#/">İş Envanteri</a>
    ${nav("#/", "Ana sayfa")}${nav("#/liste", "Tüm uygulamalar", S.apps.length)}
    ${S.areas.map(a => nav("#/alan/" + a.key, a.name, S.apps.filter(x => x.area === a.key).length))}
    <hr>${nav("#/isler", "İş takibi", S.tasks.filter(t => t.status !== "bitti").length)}${nav("#/ayarlar", "Ayarlar")}
    <div class="who">${S.user.displayName}<br><button class="linkish" data-act="logout">Çıkış yap</button></div>
  </nav><main>${S.broken.length > 0 && h`<div class="notice bad">Okunamayan kayıt dosyası var: ${S.broken.join(", ")}. JSON yapısı bozulmuş olabilir; data klasöründeki yedekten geri yükleyin.</div>`}${body}</main></div>`;
}

/* ---------- Sayfalar ---------- */
function home() {
  const n = S.apps.length;
  if (!n) return shell(h`<div class="head"><div><h1>İlk uygulamanızı ekleyin</h1><p class="sub">Önce tüm işleri kısaca listeleyin, ayrıntıları sonra doldurun.</p></div></div>
    <div class="acts"><a class="btn main" href="#/toplu">Listeyi toplu ekle</a><a class="btn" href="#/yeni">Tek uygulama ekle</a></div>`, "#/");
  const gaps = S.apps.filter(a => a.status !== "pasif" && missing(a).length)
    .sort((a, b) => (b.criticality === "yuksek") - (a.criticality === "yuksek") || percent(a) - percent(b)).slice(0, 6);
  const recent = [...S.apps].sort(newest).slice(0, 6);
  const open = S.tasks.filter(t => t.status !== "bitti").sort(taskSort).slice(0, 5);
  const cnt = k => S.apps.filter(a => a.status === k).length;
  shell(h`<div class="head"><div><h1>Ana sayfa</h1></div><div class="acts"><a class="btn" href="#/toplu">Toplu ekle</a><a class="btn main" href="#/yeni">Uygulama ekle</a></div></div>
  <section class="panel"><div class="total"><b>${n}</b><span>uygulama: ${cnt("aktif")} aktif, ${cnt("test")} test, ${cnt("pasif")} pasif</span></div>
    <div class="split" aria-hidden="true">${S.areas.map(a => { const c = S.apps.filter(x => x.area === a.key).length; return c > 0 && h`<i style="flex:${c};background:${color(a.key)}"></i>`; })}</div>
    <div class="arealist">${S.areas.map(a => h`<a href="#/alan/${a.key}"><i class="dot" style="background:${color(a.key)}"></i><b>${a.name}</b><span>${S.apps.filter(x => x.area === a.key).length}</span></a>`)}</div></section>
  <div class="two">
    <section class="panel"><h2>Dokümanı eksik işler</h2>${gaps.length ? h`<ul class="rows">${gaps.map(a => h`<li><div class="qhead" style="margin:0"><a href="#/uygulama/${a.id}">${a.name}</a>${meter(a)}</div><div class="meta">Eksik: ${missing(a).slice(0, 3).join(", ")}${missing(a).length > 3 && ` ve ${missing(a).length - 3} bilgi daha`}</div></li>`)}</ul>` : h`<p class="empty">Aktif işlerin temel bilgileri tamam.</p>`}</section>
    <div><section class="panel"><h2>Açık işler</h2>${open.length ? h`<ul class="rows">${open.map(t => h`<li><a href="#/is/${t.id}">${t.title}</a><div class="meta">${[TASK[t.status], t.owner, t.due && "Son tarih " + day(t.due)].filter(Boolean).join(", ")}</div></li>`)}</ul>` : h`<p class="empty">Açık iş yok.</p>`}</section>
    <section class="panel"><h2>Son güncellenenler</h2><ul class="rows">${recent.map(a => h`<li><a href="#/uygulama/${a.id}">${a.name}</a><div class="meta">${a.updatedBy}, ${stamp(a.updatedAt)}</div></li>`)}</ul></section></div>
  </div>`, "#/");
}

function filtered(area) {
  const { q, status, owner } = S.filter, words = fold(q).split(/\s+/).filter(Boolean);
  return S.apps.filter(a => (!area || a.area === area) && (!status || a.status === status) && (!owner || a.owner === owner)
    && (!words.length || (t => words.every(w => t.includes(w)))(hay(a))));
}
function rowsHtml(area) {
  const list = filtered(area);
  if (!list.length) return h`<div class="panel empty">${S.apps.some(a => !area || a.area === area) ? "Bu filtreye uyan uygulama yok." : "Bu alanda henüz uygulama yok."}</div>`;
  return h`<div class="scroll"><table><thead><tr><th>Uygulama</th>${!area && h`<th>Alan</th>`}<th>Durum</th><th>Kritiklik</th><th>Sorumlu</th><th>Sunucu</th><th>Doküman</th></tr></thead><tbody>
  ${list.map(a => h`<tr><td class="name"><a href="#/uygulama/${a.id}">${a.name}</a><div class="meta clip">${a.purpose}</div></td>${!area && h`<td>${areaTag(a.area)}</td>`}<td><span class="tag ${a.status}">${STATUS[a.status]}</span></td><td>${CRIT[a.criticality]}</td><td>${a.owner}</td><td>${a.server}</td><td>${meter(a)}</td></tr>`)}</tbody></table></div>`;
}
function list(area) {
  const a = area && areaOf(area), owners = Object.fromEntries([...new Set(S.apps.map(x => x.owner).filter(Boolean))].sort().map(o => [o, o]));
  shell(h`<div class="head"><div><h1>${a ? a.name : "Tüm uygulamalar"}</h1><p class="sub" id="count"></p></div><div class="acts"><button class="btn" data-act="csv" data-area="${area}">Excel'e aktar</button><a class="btn main" href="#/yeni/${area}">Uygulama ekle</a></div></div>
  <div class="filters"><input type="search" id="q" value="${S.filter.q}" placeholder="Ad, sorgu, tablo, sunucu, kullanıcı ara" aria-label="Ara">
  <select id="fs" aria-label="Durum">${options(STATUS, S.filter.status, "Tüm durumlar")}</select><select id="fo" aria-label="Sorumlu">${options(owners, S.filter.owner, "Tüm sorumlular")}</select></div><div id="rows"></div>`, a ? "#/alan/" + area : "#/liste");
  const upd = () => { S.filter = { q: $("#q").value, status: $("#fs").value, owner: $("#fo").value }; $("#rows").innerHTML = rowsHtml(area); $("#count").textContent = filtered(area).length + " kayıt"; };
  ["#q", "#fs", "#fo"].forEach(s => $(s).addEventListener("input", upd)); upd();
}

const link = v => /^https?:\/\/\S+$/i.test(v) ? h`<a href="${v}" target="_blank" rel="noopener">${v}</a>` : v;
const show = (l, v) => h`<div class="${String(v ?? "").length > 40 || /\n/.test(v ?? "") ? "wide" : ""}"><dt>${l}</dt><dd>${String(v ?? "").trim() ? link(v) : h`<span class="empty">Girilmedi</span>`}</dd></div>`;
function appBody(a) {
  return SECTIONS.map(s => {
    if (s.area) {
      const ar = areaOf(a.area), used = ar.fields.filter(f => a.extra?.[f.key]);
      const lost = Object.keys(a.extra || {}).filter(k => a.extra[k] && !ar.fields.some(f => f.key === k));
      return ar.fields.length + lost.length > 0 && h`<section class="panel"><h2>${ar.name} bilgileri</h2><dl class="grid">${ar.fields.map(f => show(f.label, a.extra?.[f.key]))}${lost.map(k => show(k, a.extra[k]))}</dl></section>`;
    }
    return h`<section class="panel"><h2>${s.title}</h2><dl class="grid">${s.fields.map(f => show(f.l, a[f.k]))}</dl>
    ${s.queries && (a.queries || []).map((q, i) => h`<div class="query"><div class="qhead"><div><b>${q.title || "Sorgu " + (i + 1)}</b><div class="meta">${[q.db, q.description].filter(Boolean).join(": ")}</div></div><button class="btn small noprint" data-act="copy">Kopyala</button></div><pre tabindex="0">${q.sql}</pre></div>`)}
    ${s.queries && !a.queries?.length && h`<p class="empty query">Sorgu eklenmedi.</p>`}</section>`;
  });
}
function facts(a) {
  return h`<section class="panel"><dl class="facts"><div><dt>Alan</dt><dd>${areaTag(a.area)}</dd></div><div><dt>Durum</dt><dd><span class="tag ${a.status}">${STATUS[a.status]}</span></dd></div>
  <div><dt>Kritiklik</dt><dd><span class="tag ${a.criticality}">${CRIT[a.criticality]}</span></dd></div>${HEAD.map(f => show(f.l, a[f.k]))}<div><dt>Doküman</dt><dd>${meter(a)}</dd></div></dl></section>`;
}
function detail(id) {
  const a = appOf(id); if (!a) return notFound();
  const m = missing(a), tasks = S.tasks.filter(t => t.appId === id && t.status !== "bitti").sort(taskSort);
  const ch = [...(a.changes || [])].sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at));
  shell(h`<div class="head"><div><h1>${a.name}</h1><p class="sub">${a.updatedBy} güncelledi, ${stamp(a.updatedAt)}</p></div>
  <div class="acts"><a class="btn main" href="#/duzenle/${id}">Düzenle</a><a class="btn" href="#/surumler/${id}">Eski sürümler</a><button class="btn" data-act="print">Yazdır</button><button class="btn danger" data-act="delApp" data-id="${id}">Sil</button></div></div>
  ${m.length > 0 && h`<div class="notice noprint">Eksik bilgiler: ${m.join(", ")}</div>`}
  <div class="detail"><div>${appBody(a)}
    <section class="panel"><h2>Değişiklik geçmişi</h2>
      <form class="grid noprint" data-form="change" data-id="${id}">
        <label class="f"><span>Tarih</span><input type="date" name="date" value="${today()}" required></label><label class="f"><span>Sürüm (varsa)</span><input name="release"></label>
        <label class="f wide"><span>Ne değişti?</span><textarea name="what" rows="2" required></textarea></label><label class="f wide"><span>Neden?</span><input name="why"></label>
        <div class="wide"><button class="btn main">Değişikliği kaydet</button> <span class="err"></span></div></form>
      <ul class="rows query">${ch.length ? ch.map(c => h`<li><b>${c.what}</b>${c.why && h`<div>Neden: ${c.why}</div>`}<div class="meta">${[day(c.date), c.who, c.release && "Sürüm " + c.release].filter(Boolean).join(", ")}</div></li>`) : h`<li class="empty">Kayıtlı değişiklik yok.</li>`}</ul></section></div>
  <aside>${facts(a)}<section class="panel"><h2>Açık işler</h2>${tasks.length > 0 && h`<ul class="rows">${tasks.map(t => h`<li><a href="#/is/${t.id}">${t.title}</a><div class="meta">${[TASK[t.status], t.owner].filter(Boolean).join(", ")}</div></li>`)}</ul>`}<p style="margin-top:10px"><a class="btn small noprint" href="#/yeniis/${id}">İş ekle</a></p></section></aside></div>`, "#/alan/" + a.area);
}
const notFound = () => shell(h`<h1>Kayıt bulunamadı</h1><p class="sub">Silinmiş olabilir. <a href="#/liste">Tüm uygulamalara dön</a></p>`);

/* ---------- Düzenleme ---------- */
const input = (f, v) => h`<label class="f ${f.m ? "wide" : ""}"><span>${f.l}</span>${f.hint && h`<small>${f.hint}</small>`}${f.m ? h`<textarea name="${f.k}" rows="${f.m}">
${v}</textarea>` : h`<input name="${f.k}" value="${v}" ${f.people ? new Raw('list="people"') : ""}>`}</label>`;
const people = () => h`<datalist id="people">${S.users.map(u => h`<option value="${u.displayName}"></option>`)}</datalist>`;
const qEdit = (q = {}) => h`<div class="qedit"><div class="grid"><label class="f"><span>Sorgu adı</span><input data-q="title" value="${q.title}"></label><label class="f"><span>Veritabanı / bağlantı</span><input data-q="db" value="${q.db}"></label>
  <label class="f wide"><span>Ne yapıyor?</span><input data-q="description" value="${q.description}"></label><label class="f wide"><span>SQL</span><textarea data-q="sql" class="sql" rows="8" spellcheck="false">
${q.sql}</textarea></label></div><p style="margin-top:10px"><button type="button" class="btn small danger" data-act="rmQuery">Sorguyu kaldır</button></p></div>`;
const extraHtml = (k, extra) => { const ar = areaOf(k); return ar.fields.length > 0 && h`<section class="panel"><h2>${ar.name} bilgileri</h2><div class="grid">${ar.fields.map(f => input({ k: "x_" + f.key, l: f.label, m: f.multiline ? 4 : 0 }, extra?.[f.key]))}</div></section>`; };
let editing = null;
function edit(id, area) {
  const a = id ? appOf(id) : { area: S.areas.some(x => x.key === area) ? area : S.areas[0].key, status: "aktif", criticality: "orta", owner: S.user.displayName, queries: [], extra: {} };
  if (!a) return notFound();
  editing = structuredClone(a);
  shell(h`<div class="head"><div><h1>${id ? a.name : "Yeni uygulama"}</h1><p class="sub">Yalnızca ad ve alan zorunlu. Kalanını sonra tamamlayabilirsiniz.</p></div></div>
  <form data-form="app">${people()}<section class="panel"><h2>Kimlik</h2><div class="grid">
    <label class="f wide"><span>Uygulama adı</span><input name="name" value="${a.name}" required maxlength="200"></label>
    <label class="f"><span>Alan</span><select name="area" id="area">${options(Object.fromEntries(S.areas.map(x => [x.key, x.name])), a.area)}</select></label>
    <label class="f"><span>Durum</span><select name="status">${options(STATUS, a.status)}</select></label>
    <label class="f"><span>Kritiklik</span><select name="criticality">${options(CRIT, a.criticality)}</select></label>
    ${HEAD.map(f => input({ ...f, people: 1 }, a[f.k]))}</div></section>
  ${SECTIONS.map(s => s.area ? h`<div id="extra">${extraHtml(a.area, a.extra)}</div>` : h`<section class="panel"><h2>${s.title}</h2><div class="grid">${s.fields.map(f => input(f, a[f.k]))}</div>
    ${s.queries && h`<h2 style="margin-top:20px">Sorgular</h2><div id="queries">${(a.queries || []).map(qEdit)}</div><button type="button" class="btn" data-act="addQuery">Sorgu ekle</button>`}</section>`)}
  <div class="savebar"><span class="err" role="alert"></span><button class="btn main">Kaydet</button><a class="btn" href="${id ? "#/uygulama/" + id : "#/liste"}">Vazgeç</a></div></form>`, "#/alan/" + a.area);
  $("#area").addEventListener("change", e => { readExtra(); $("#extra").innerHTML = part(extraHtml(e.target.value, editing.extra)); });
}
const readExtra = () => { editing.extra ||= {}; $$("#extra [name]").forEach(i => editing.extra[i.name.slice(2)] = i.value.trim()); };
const SECRET = /(password|passwd|pwd|şifre|sifre|parola|identified\s+by)\s*[:=\s]\s*['"]?[^\s'";,<]{4,}/i;
async function saveApp(f) {
  readExtra();
  const o = { ...editing };
  for (const [k, v] of new FormData(f)) if (!k.startsWith("x_")) o[k] = String(v).trim();
  o.queries = $$(".qedit", f).map(b => Object.fromEntries($$("[data-q]", b).map(i => [i.dataset.q, i.value.trim()]))).filter(q => q.sql || q.title || q.description);
  const texts = [...Object.entries(o).filter(([k, v]) => typeof v === "string" && k !== "secretPlace").map(x => x[1]), ...Object.values(o.extra), ...o.queries.flatMap(q => Object.values(q))];
  if (texts.some(t => SECRET.test(t)) && !confirm("Metinde şifre olabilecek bir ifade var. Kayıtlar şifrelenmeden saklanır.\n\nYine de kaydedilsin mi?")) return;
  const r = await call(o.id ? "apps/" + o.id : "apps", o);
  await load(); toast("Kaydedildi"); go("#/uygulama/" + r.id);
}

/* ---------- Sürümler ---------- */
const LABELS = { name: "Ad", area: "Alan", status: "Durum", criticality: "Kritiklik", queries: "Sorgular", extra: "Alana özel bilgiler", changes: "Değişiklik geçmişi" };
[...HEAD, ...SECTIONS.flatMap(s => s.fields || [])].forEach(f => LABELS[f.k] = f.l);
async function versions(id, v) {
  const a = appOf(id); if (!a) return notFound();
  const at = location.hash, hist = await call(`apps/${id}/history`);
  if (location.hash !== at) return;
  if (v) {
    const old = hist.find(x => x.version == v); if (!old) return notFound();
    return shell(h`<div class="head"><div><h1>${old.name}</h1><p class="sub">Sürüm ${old.version}: ${old.updatedBy}, ${stamp(old.updatedAt)}</p></div><div class="acts"><button class="btn main" data-act="restore" data-id="${id}" data-v="${v}">Bu sürüme dön</button><a class="btn" href="#/surumler/${id}">Sürüm listesi</a></div></div>
    <div class="detail"><div>${appBody(old)}</div><aside>${facts(old)}</aside></div>`);
  }
  const all = [a, ...hist];
  const diff = (n, o) => Object.keys(LABELS).filter(k => JSON.stringify(n[k] ?? "") !== JSON.stringify(o[k] ?? "")).map(k => LABELS[k]).join(", ") || "İçerik aynı";
  shell(h`<div class="head"><div><h1>${a.name}: eski sürümler</h1><p class="sub"><a href="#/uygulama/${id}">Uygulamaya dön</a></p></div></div><section class="panel"><ul class="rows">
  ${all.map((x, i) => h`<li>${i ? h`<a href="#/surumler/${id}/${x.version}">Sürüm ${x.version}</a>` : h`<b>Sürüm ${x.version} (şu anki)</b>`}<div>${all[i + 1] ? "Değişen: " + diff(x, all[i + 1]) : "İlk kayıt"}</div><div class="meta">${x.updatedBy}, ${stamp(x.updatedAt)}</div></li>`)}</ul></section>`);
}

/* ---------- İş takibi ---------- */
const taskSort = (a, b) => (a.status === "bitti") - (b.status === "bitti") || (a.due || "9999").localeCompare(b.due || "9999") || newest(a, b);
function tasks() {
  const l = S.tasks.filter(t => S.tasksDone || t.status !== "bitti").sort(taskSort);
  shell(h`<div class="head"><div><h1>İş takibi</h1><p class="sub">Kim, hangi uygulamada, ne yapıyor?</p></div><div class="acts"><a class="btn main" href="#/yeniis">İş ekle</a></div></div>
  <p class="filters"><label class="check"><input type="checkbox" id="done" ${S.tasksDone ? new Raw("checked") : ""}>Tamamlananları göster</label></p>
  ${l.length ? h`<div class="scroll"><table><thead><tr><th>İş</th><th>Uygulama</th><th>Durum</th><th>Sorumlu</th><th>Son tarih</th></tr></thead><tbody>${l.map(t => h`<tr><td class="name"><a href="#/is/${t.id}">${t.title}</a><div class="meta clip">${t.note}</div></td><td>${appOf(t.appId) && h`<a href="#/uygulama/${t.appId}">${appOf(t.appId).name}</a>`}</td><td><span class="tag ${t.status}">${TASK[t.status]}</span></td><td>${t.owner}</td><td>${t.due && t.due < today() && t.status !== "bitti" ? h`<span class="tag yuksek">${day(t.due)} geçti</span>` : day(t.due)}</td></tr>`)}</tbody></table></div>` : h`<div class="panel empty">Açık iş yok.</div>`}`, "#/isler");
  $("#done").onchange = e => { S.tasksDone = e.target.checked; tasks(); };
}
function taskEdit(id, appId) {
  const t = id ? S.tasks.find(x => x.id === id) : { status: "bekliyor", owner: S.user.displayName, appId };
  if (!t) return notFound();
  editing = structuredClone(t);
  shell(h`<div class="head"><div><h1>${id ? t.title : "Yeni iş"}</h1>${id && h`<p class="sub">${t.updatedBy}, ${stamp(t.updatedAt)}</p>`}</div>${id && h`<div class="acts"><button class="btn danger" data-act="delTask" data-id="${id}">Sil</button></div>`}</div>
  <form class="panel" data-form="task">${people()}<div class="grid"><label class="f wide"><span>Yapılacak iş</span><input name="title" value="${t.title}" required maxlength="200"></label>
  <label class="f"><span>Uygulama</span><select name="appId">${options(Object.fromEntries(S.apps.map(a => [a.id, a.name])), t.appId, "Uygulama seçilmedi")}</select></label><label class="f"><span>Durum</span><select name="status">${options(TASK, t.status)}</select></label>
  ${input({ k: "owner", l: "Sorumlu", people: 1 }, t.owner)}<label class="f"><span>Son tarih</span><input type="date" name="due" value="${t.due}"></label>${input({ k: "note", l: "Notlar", m: 5 }, t.note)}</div>
  <p class="acts" style="margin-top:16px"><span class="err" role="alert"></span><button class="btn main">Kaydet</button><a class="btn" href="#/isler">Vazgeç</a></p></form>`, "#/isler");
}

/* ---------- Toplu ekleme ---------- */
const parseBulk = t => t.split(/\r?\n/).filter(l => l.trim()).map(l => {
  const [name, area, purpose, server] = l.split(l.includes("\t") ? "\t" : ";").map(x => x.trim());
  const ar = S.areas.find(a => fold(a.name) === fold(area));
  return { name, area: ar?.key, purpose: purpose || "", server: server || "", problem: !name ? "Ad yok" : !ar ? `Alan tanınmadı: ${area || "boş"}` : S.apps.some(a => a.area === ar.key && fold(a.name) === fold(name)) ? "Zaten kayıtlı" : "" };
});
function bulk() {
  shell(h`<div class="head"><div><h1>Toplu ekle</h1><p class="sub">Her satıra bir uygulama yazın: ad; alan; amaç; sunucu. Excel'den dört sütunu kopyalayıp da yapıştırabilirsiniz.</p></div></div>
  <form class="panel" data-form="bulk"><label class="f"><span>Uygulamalar</span><small>Alanlar: ${S.areas.map(a => a.name).join(", ")}</small><textarea name="text" id="bulk" rows="10" placeholder="Günlük satış raporu; BO; Bölge bazında satış takibi; SUNUCU01"></textarea></label><div id="preview" style="margin:12px 0"></div><span class="err" role="alert"></span><button class="btn main" id="bulkGo" disabled>Ekle</button></form>`, "#/liste");
  $("#bulk").oninput = e => {
    const r = parseBulk(e.target.value), ok = r.filter(x => !x.problem), bad = r.filter(x => x.problem);
    $("#preview").innerHTML = h`${bad.length > 0 && h`<ul class="rows notice">${bad.map(x => h`<li>${x.name || "(adsız)"}: ${x.problem}</li>`)}</ul>`}`;
    $("#bulkGo").disabled = !ok.length; $("#bulkGo").textContent = ok.length ? `${ok.length} uygulamayı ekle` : "Ekle";
  };
}

/* ---------- Ayarlar ---------- */
const fieldRow = f => h`<div class="acts afield" data-key="${f.key}" style="margin-bottom:8px"><input data-a="label" value="${f.label}" aria-label="Bilgi adı" style="flex:1 1 200px;width:auto"><label class="check"><input type="checkbox" data-a="multi" ${f.multiline ? new Raw("checked") : ""}>Uzun metin</label><button type="button" class="btn small danger" data-act="rmRow">Kaldır</button></div>`;
const areaRow = a => h`<div class="qedit aarea" data-key="${a.key}"><label class="f"><span>Alan adı</span><input data-a="name" value="${a.name}"></label><p class="meta" style="margin:12px 0 6px">Bu alana özel bilgiler</p><div class="fields">${a.fields.map(fieldRow)}</div><div class="acts"><button type="button" class="btn small" data-act="addField">Bilgi ekle</button><button type="button" class="btn small danger" data-act="rmArea">Alanı kaldır</button></div></div>`;
function settings() {
  shell(h`<div class="head"><div><h1>Ayarlar</h1></div></div>
  <form class="panel" data-form="password"><h2>Şifremi değiştir</h2><div class="grid"><label class="f"><span>Mevcut şifre</span><input type="password" name="current" autocomplete="current-password" required></label><label class="f"><span>Yeni şifre (en az 10 karakter)</span><input type="password" name="next" autocomplete="new-password" minlength="10" required></label></div><p style="margin-top:14px"><span class="err" role="alert"></span> <button class="btn">Şifreyi değiştir</button></p></form>
  ${S.user.isAdmin && h`<section class="panel"><h2>Kullanıcılar</h2><ul class="rows">${S.users.map(u => h`<li class="qhead" style="margin:0"><div><b>${u.displayName}</b><div class="meta">${u.username}${u.isAdmin && ", yönetici"}</div></div>${u.username !== S.user.username && h`<div class="acts"><button class="btn small" data-act="resetUser" data-id="${u.username}">Yeni şifre ver</button><button class="btn small danger" data-act="delUser" data-id="${u.username}">Sil</button></div>`}</li>`)}</ul>
    <form class="query" data-form="user"><div class="grid"><label class="f"><span>Ad soyad</span><input name="displayName" required></label><label class="f"><span>Kullanıcı adı</span><input name="username" autocomplete="off" required></label><label class="f"><span>Geçici şifre (en az 10 karakter)</span><input name="password" type="password" autocomplete="new-password" minlength="10" required></label><label class="check"><input type="checkbox" name="isAdmin">Yönetici</label></div><p style="margin-top:14px"><span class="err" role="alert"></span> <button class="btn main">Kullanıcı ekle</button></p></form></section>
  <form class="panel" data-form="areas"><h2>Alanlar</h2><div id="areas">${S.areas.map(areaRow)}</div><p class="acts"><span class="err" role="alert"></span><button type="button" class="btn" data-act="addArea">Alan ekle</button><button class="btn main">Alanları kaydet</button></p></form>`}`, "#/ayarlar");
}

/* ---------- Giriş ---------- */
function gate(s) {
  if (s.needsSetup && !s.canSetup) { $("#root").innerHTML = h`<div class="gate"><div class="panel"><h1>Kurulum bekleniyor</h1><p class="sub">İlk kullanıcıyı oluşturmak için bu sayfayı sunucunun kendisinde localhost adresiyle açın.</p></div></div>`; return; }
  const n = s.needsSetup;
  $("#root").innerHTML = h`<div class="gate"><form class="panel" data-form="${n ? "setup" : "login"}"><h1>İş Envanteri</h1>${n && h`<p class="sub">İlk kullanıcıyı oluşturun. Bu hesap yönetici olur.</p><label class="f"><span>Ad soyad</span><input name="displayName" required></label>`}
  <label class="f"><span>Kullanıcı adı</span><input name="username" autocomplete="username" required autofocus></label><label class="f"><span>Şifre${n && " (en az 10 karakter)"}</span><input name="password" type="password" autocomplete="${n ? "new-password" : "current-password"}" required></label><span class="err" role="alert"></span><button class="btn main" style="justify-content:center">${n ? "Hesabı oluştur" : "Giriş yap"}</button></form></div>`;
}

/* ---------- Olaylar ---------- */
const forms = {
  async login(f) { await call("login", Object.fromEntries(new FormData(f))); await start(); },
  async setup(f) { await call("setup", Object.fromEntries(new FormData(f))); await start(); },
  app: saveApp,
  async task(f) {
    const o = { ...editing, ...Object.fromEntries(new FormData(f)) }, closing = o.status === "bitti" && editing.status !== "bitti" && o.appId;
    await call(o.id ? "tasks/" + o.id : "tasks", o); await load();
    toast(closing ? "İş tamamlandı. Uygulamada bir değişiklik yaptıysanız geçmişe ekleyin." : "Kaydedildi"); go(closing ? "#/uygulama/" + o.appId : "#/isler");
  },
  async change(f) { await call(`apps/${f.dataset.id}/changes`, Object.fromEntries(new FormData(f))); await load(); toast("Değişiklik kaydedildi"); dirty = false; render(); },
  async bulk(f) {
    const ok = parseBulk(f.text.value).filter(x => !x.problem); let n = 0;
    try { for (const { problem, ...x } of ok) { await call("apps", { ...x, status: "aktif", criticality: "orta", owner: S.user.displayName, queries: [], extra: {} }); n++; } }
    catch (e) { await load().catch(() => { }); throw new Error(`${n} uygulama eklendi, sonra durdu: ${e.message}`); }
    await load(); toast(n + " uygulama eklendi"); go("#/liste");
  },
  async password(f) { await call("password", Object.fromEntries(new FormData(f))); f.reset(); dirty = false; toast("Şifreniz değişti"); },
  async user(f) { const o = Object.fromEntries(new FormData(f)); o.isAdmin = f.isAdmin.checked; await call("users", o); await load(); toast("Kullanıcı eklendi"); dirty = false; settings(); },
  async areas() {
    const mk = () => "a" + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
    const v = $$(".aarea").map(a => ({ key: a.dataset.key || mk(), name: $("[data-a=name]", a).value.trim(), fields: $$(".afield", a).map(x => ({ key: x.dataset.key || mk(), label: $("[data-a=label]", x).value.trim(), multiline: $("[data-a=multi]", x).checked })) }));
    await call("areas", v); await load(); toast("Alanlar kaydedildi"); dirty = false; settings();
  }
};
document.addEventListener("submit", async e => {
  const f = e.target.closest("[data-form]"); if (!f) return; e.preventDefault();
  const b = $("button:not([type=button])", f), err = $(".err", f); err.textContent = ""; b.disabled = true;
  try { await forms[f.dataset.form](f); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
});
const NOTRACK = ["login", "setup"];
document.addEventListener("input", e => { const f = e.target.closest("[data-form]"); if (f && !NOTRACK.includes(f.dataset.form)) dirty = true; });

const add = (box, html) => { box.insertAdjacentHTML("beforeend", part(html)); $("input", box.lastElementChild)?.focus(); dirty = true; };
const acts = {
  async logout() { if (dirty && !confirm("Kaydedilmemiş değişiklikler var. Yine de çıkılsın mı?")) return; await call("logout", {}); dirty = false; S.user = null; await start(); },
  print() { window.print(); },
  async copy(b) {
    const t = b.closest(".query").querySelector("pre");
    try { await navigator.clipboard.writeText(t.textContent); }
    catch { const r = document.createRange(), s = getSelection(); r.selectNodeContents(t); s.removeAllRanges(); s.addRange(r); document.execCommand("copy"); s.removeAllRanges(); } // http adreslerinde pano API'si kapalı
    toast("Sorgu kopyalandı");
  },
  addQuery() { add($("#queries"), qEdit()); },
  rmQuery(b) { const x = b.closest(".qedit"); if (!$("[data-q=sql]", x).value.trim() || confirm("Bu sorgu kaldırılsın mı?")) { x.remove(); dirty = true; } },
  addArea() { add($("#areas"), areaRow({ key: "", name: "", fields: [] })); },
  addField(b) { add($(".fields", b.closest(".aarea")), fieldRow({ key: "", label: "" })); },
  rmRow(b) { b.closest(".afield").remove(); dirty = true; },
  rmArea(b) { b.closest(".aarea").remove(); dirty = true; },
  async delApp(b) { const a = appOf(b.dataset.id); if (!confirm(`"${a.name}" silinsin mi?\n\nDosya data/trash klasörüne taşınır.`)) return; await call(`apps/${a.id}/delete`, {}); await load(); toast("Silindi"); go("#/liste"); },
  async delTask(b) { if (!confirm("Bu iş silinsin mi?")) return; await call(`tasks/${b.dataset.id}/delete`, {}); await load(); toast("Silindi"); go("#/isler"); },
  async restore(b) {
    if (!confirm(`Sürüm ${b.dataset.v} geri yüklensin mi?\n\nŞu anki hali de eski sürümlerde kalır.`)) return;
    const old = (await call(`apps/${b.dataset.id}/history`)).find(x => x.version == b.dataset.v);
    await call("apps/" + b.dataset.id, { ...old, version: appOf(b.dataset.id).version }); await load(); toast("Geri yüklendi"); go("#/uygulama/" + b.dataset.id);
  },
  async resetUser(b) { const p = prompt(`${b.dataset.id} için geçici şifre (en az 10 karakter):`); if (!p) return; await call(`users/${encodeURIComponent(b.dataset.id)}/password`, { password: p }); toast("Şifre değişti. Kullanıcı girişten sonra kendi şifresini belirlesin."); },
  async delUser(b) { if (!confirm(`${b.dataset.id} silinsin mi? Kayıtları kalır.`)) return; await call(`users/${encodeURIComponent(b.dataset.id)}/delete`, {}); await load(); toast("Kullanıcı silindi"); settings(); },
  csv(b) {
    const cols = [["Ad", a => a.name], ["Alan", a => areaOf(a.area).name], ["Durum", a => STATUS[a.status]], ["Kritiklik", a => CRIT[a.criticality]], ...[...HEAD, ...SECTIONS.flatMap(s => s.fields || [])].map(f => [f.l, a => a[f.k]]), ["Sorgu sayısı", a => a.queries?.length || 0], ["Doküman %", percent], ["Son güncelleme", a => stamp(a.updatedAt)]];
    const cell = v => { v = String(v ?? ""); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }; // formül olarak çalışmasın
    const csv = "\ufeff" + [cols.map(c => cell(c[0])), ...filtered(b.dataset.area).map(a => cols.map(c => cell(c[1](a))))].map(r => r.join(";")).join("\r\n");
    const l = document.createElement("a"); l.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); l.download = `is-envanteri-${today()}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000);
  }
};
document.addEventListener("click", async e => { const b = e.target.closest("[data-act]"); if (!b) return; try { await acts[b.dataset.act](b); } catch (x) { toast(x.message); } });
addEventListener("beforeunload", e => { if (dirty) e.preventDefault(); });

/* ---------- Yönlendirme ---------- */
async function render() {
  const [p, id, x] = location.hash.replace(/^#\/?/, "").split("/");
  const pages = { "": home, liste: () => list(""), alan: () => list(id), uygulama: () => detail(id), yeni: () => edit(null, id), duzenle: () => edit(id), surumler: () => versions(id, x), isler: tasks, is: () => taskEdit(id), yeniis: () => taskEdit(null, id), toplu: bulk, ayarlar: settings };
  await (Object.hasOwn(pages, p) ? pages[p] : notFound)(); scrollTo(0, 0);
}
addEventListener("hashchange", async () => {
  if (location.hash === lastHash) return;
  if (dirty && !confirm("Kaydedilmemiş değişiklikler var. Sayfadan çıkılsın mı?")) { history.replaceState(null, "", lastHash || "#/"); return; }
  dirty = false; lastHash = location.hash;
  if (!S.user) return;
  try { await load(); await render(); } catch (e) { toast(e.message); } // diğer kişinin değişiklikleri her geçişte gelir
});
async function start() {
  const s = await call("session"); S.user = s.user;
  if (!s.user) return gate(s);
  await load(); await render();
}
start().catch(e => { $("#root").innerHTML = h`<div class="gate"><p>${e.message}</p></div>`; });
