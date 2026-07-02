# IoC Tespiti Mimari Geçiş Planı

> **Geçici doküman** — plugin tabanlı IoC çıkarım pipeline'ına geçiş için yol haritası.  
> Uygulama tamamlandıktan veya karar değişince silinebilir.

**Oluşturulma:** 2026-07-02  
**Kapsam:** Sayfa içi badge taraması, popup tek satır sınıflandırması, ileride eklenecek IoC türleri (email, CVE, ASN vb.)

---

## 1. Amaç

Mevcut domain/URL/IP/hash tespitini **genişletilebilir, test edilebilir ve yanlış pozitifleri azaltan** bir mimariye taşımak.

Hedefler:

- Yeni IoC türü eklemek **tek bir plugin dosyası + registry kaydı** ile mümkün olsun.
- Sayfa metni (`collectIocRanges`) ile popup girişi (`detectIoc`) **aynı doğrulama kurallarını** paylaşsın.
- Bilinen bug'lar (e-posta local-part, dosya uzantısı false positive) sistematik çözülsün.
- “Kusursuz tek regex” beklentisi olmasın; **aday üret → öncelik → doğrula → heuristic** katmanları net ayrılsın.

---

## 2. Mevcut Durum

### 2.1 İki ayrı pipeline

| Bağlam | Girdi | Ana dosya | Çıktı |
|--------|-------|-----------|-------|
| **Classify** (tek token) | Popup input, batch satırı, background scan | `src/core/ioc/detect.ts` | `{ kind, value }` |
| **Extract** (metin tarama) | Sayfa text node'ları | `src/content/content-scan.ts` → `collectIocRanges` | `IocRange[]` |

Bu iki dünya **aynı kuralları paylaşmıyor**; domain regex'i extract tarafında daha gevşek.

### 2.2 Dosya dağılımı (bugün)

```
src/core/ioc/
  detect.ts              # Tek satır sınıflandırma (popup / orchestrator)

src/shared/
  text-ranges.ts         # URL + file hash metin çıkarımı
  ioc.ts                 # detectIocKind re-export, paylaşımlı tipler

src/content/
  state.ts               # DOMAIN_TEXT_RE, COMBINED_IP_RE, IocRange tipi, badge attr'ları
  content-scan.ts        # collectIocRanges (elle yazılmış öncelik sırası)
  page-ioc.ts            # isDomainCandidate, badge UI, blacklist
  observe.ts             # DOM tarama, textNodeMayContainIoc ön filtresi
  content-utils.ts       # text-ranges re-export

src/services/scan/
  orchestrator.ts        # detectIoc → VT tarama
```

### 2.3 Mevcut extract sırası (`collectIocRanges`)

```
1. URL      → findUrlsInText()
2. IP       → COMBINED_IP_RE + isSupportedPublicIP
3. Domain   → DOMAIN_TEXT_RE + isDomainCandidate + beforeCh === '@'
4. File     → findFileHashesInText()
```

**Eksik:** Email extractor yok; domain filtresi yalnızca `@` öncesine bakıyor.

### 2.4 Mevcut regex'ler

**Domain (sayfa):** `src/content/state.ts`

```js
/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi
```

**Domain (popup classify):** `src/core/ioc/detect.ts`

```js
/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/
```

**URL:** `src/shared/text-ranges.ts`

```js
/\b(?:https?:\/\/|hxxps?:\/\/|hxxp:\/\/)[^\s<>"')\]]+/gi
```

**File hash:** `src/shared/text-ranges.ts`

```js
/(?<![a-fA-F0-9])([a-fA-F0-9]{64}|[a-fA-F0-9]{40}|[a-fA-F0-9]{32})(?![a-fA-F0-9])/g
```

### 2.5 Bilinen sorunlar

| Senaryo | Davranış | Kök neden |
|---------|----------|-----------|
| `berkay.uymaz@gmail.com` | `berkay.uymaz` badge alır | `uymaz` 2+ harf “TLD” sayılıyor; `afterCh === '@'` kontrolü yok |
| `user.name@example.com` | `user.name` badge alır | Aynı |
| `readme.txt`, `report.pdf` | Domain badge | `.txt`/`.pdf` gerçek TLD değil ama regex kabul ediyor |
| `@gmail.com` kısmı | Doğru filtrelenir | `beforeCh === '@'` çalışıyor |
| `sub.example.co.uk` | Çoğu zaman çalışır | Regex şans eseri; PSL garantisi yok |

---

## 3. Hedef Mimari

### 3.1 Pipeline diyagramı

```
Ham metin
    │
    ▼
[Katman 0] Normalizasyon (refang, trim) — opsiyonel display ayrı tutulur
    │
    ▼
[Katman 1] Extractor registry — öncelik sırasına göre aday üret
    │       email → url → ip → domain → file → (gelecek: cve, asn, …)
    ▼
[Katman 2] Occupied range çakışma çözümü (mevcut overlapsAny)
    │
    ▼
[Katman 3] validate() — PSL, IP routable, hash format, heuristic
    │
    ▼
IocRange[] → observe.ts badge → content-scan.ts panel / scan
```

### 3.2 Temel ilke

> **Regex aday üretir; doğruluk öncelik + PSL/heuristic ile gelir.**

Endüstri referansları:

- [Public Suffix List](https://publicsuffix.org/learn/) — TLD/suffix için algoritmik çözüm yok
- [tldextract](https://github.com/john-kurkowski/tldextract) — regex'ten PSL'ye geçiş
- [text2ioc](https://github.com/juanmcristobal/text2ioc) — email önce, PSL, heuristic FP
- [ioc-extractor](https://github.com/ninoseki/ioc-extractor) — strict TLD whitelist + refang
- [tldts](https://github.com/tldts) — JS/TS PSL doğrulama (~38KB gzip)

---

## 4. Plugin Arayüzü (`IocExtractor`)

Önerilen konum: `src/core/ioc/extract/`

```typescript
// src/core/ioc/extract/types.ts

export interface ExtractContext {
  text: string;
  occupied: Array<{ start: number; end: number }>;
}

export interface IocCandidate {
  start: number;
  end: number;
  value: string;       // normalize — tarama / cache anahtarı
  display?: string;    // sayfada görünen ham parça
  meta?: Record<string, unknown>;
}

export interface IocExtractor<K extends string = string> {
  kind: K;
  priority: number;    // düşük = önce işgal eder
  scannable: boolean;  // VT / background scan destekler mi?

  /** observe.ts textNodeMayContainIoc birleşik ön filtre için */
  prefilterPattern?: RegExp;

  findCandidates(ctx: ExtractContext): IocCandidate[];
  validate(candidate: IocCandidate, ctx: ExtractContext): boolean;
}
```

### 4.1 Öncelik tablosu (sabit)

| priority | kind | scannable | Not |
|----------|------|-----------|-----|
| 10 | `email` | false* | Domain parçası duplicate edilmez; *domain kısmı ayrı taranabilir |
| 20 | `url` | true | Hostname ayrı domain badge almamalı |
| 30 | `ip` | true | Public routable filtresi |
| 40 | `domain` | true | PSL doğrulama |
| 50 | `file` | true | md5/sha1/sha256 |
| 60 | `cve` | false | Gelecek |
| 70 | `asn` | false | Gelecek |

### 4.2 Orchestrator

```typescript
// src/core/ioc/extract/collect-ranges.ts

export function collectIocRanges(
  text: string,
  registry = DEFAULT_EXTRACTORS,
): IocRange[] {
  const occupied: Array<{ start: number; end: number }> = [];
  const out: IocRange[] = [];
  const sorted = [...registry].sort((a, b) => a.priority - b.priority);

  for (const extractor of sorted) {
    for (const c of extractor.findCandidates({ text, occupied })) {
      if (!extractor.validate(c, { text, occupied })) continue;
      if (overlapsAny(c, occupied)) continue;
      occupied.push({ start: c.start, end: c.end });
      out.push({ ...c, kind: extractor.kind as ContentIocKind });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
```

`src/content/content-scan.ts` içindeki mevcut `collectIocRanges` bu modüle delegasyon yapacak (Faz 2).

---

## 5. Extractor Detayları (hedef implementasyon)

### 5.1 Email (`email.ts`) — Faz 1

**findCandidates:**

```js
/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
// + defang: [at], (at), @ korunur
```

**validate:**

- `@` sonrası domain kısmı `getDomain()` ile geçerli olmalı
- Local-part tek başına domain çıkarımına dahil edilmemeli (occupied zaten kaplar)

**Davranış:**

- `berkay.uymaz@gmail.com` → yalnızca email aralığı (veya email scannable değilse hiç badge yok — ürün kararı)
- Email badge istenmiyorsa: email aralığını sadece **occupied** için kullan, badge üretme

### 5.2 URL (`url.ts`)

Mevcut `findUrlsInText` + `isLikelyHttpUrl` taşınır.

- `src/shared/text-ranges.ts` içindeki URL mantığı korunur veya extractor'a taşınır
- Defang: `hxxp://`, `hxxps://` (zaten var)

### 5.3 IP (`ip.ts`)

Mevcut `COMBINED_IP_RE` + `isPublicRoutableIp` taşınır.

- `src/content/state.ts` → `src/core/ioc/extract/ip.ts` veya `src/core/ioc/patterns/ip.ts`

### 5.4 Domain (`domain.ts`) — Faz 1 kritik

**findCandidates:** Mevcut `DOMAIN_TEXT_RE` (gevşek aday)

**validate (yeni):**

```typescript
import { getDomain } from 'tldts';

function isRegistrableDomain(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h || h === 'localhost') return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return false;
  return getDomain(h, { allowPrivateDomains: true }) !== null;
}
```

**Ek bağlam kuralları:**

- `beforeCh === '@'` veya `afterCh === '@'` → reddet (email local-part / domain ayrımı)
- İsteğe bağlı: bilinen dosya uzantısı kara listesi (`.txt`, `.pdf`, `.json`, `.xml`, `.html`, `.css`, `.exe`)

`tldts` bağımlılığı:

```bash
npm install tldts
```

Bundle: ~95KB minified, ~38KB gzip — content script için kabul edilebilir; `tldts-experimental` bellek için alternatif.

### 5.5 File hash (`file.ts`)

Mevcut `findFileHashesInText` taşınır. URL occupied olduktan sonra çalıştığı için query string hex çakışması azalır.

### 5.6 Gelecek türler (şablon)

| kind | findCandidates | validate | scannable |
|------|----------------|----------|-----------|
| `cve` | `CVE-\d{4}-\d{4,7}` | yıl aralığı | false — bilgi paneli |
| `asn` | `\bAS\d{1,10}\b` | sayı > 0 | false |
| `mac` | MAC regex | format | false |

---

## 6. Normalizasyon Katmanı (Katman 0)

Önerilen: `src/core/ioc/normalize.ts`

```typescript
export function refangText(text: string): string {
  return text
    .replace(/\[\.\]/g, '.')
    .replace(/\(\.\)/g, '.')
    .replace(/\[:?\]/g, ':')
    .replace(/hxxps?:\/\//gi, (m) => m.replace(/xx/g, 'tt'))
    .replace(/\[at\]/gi, '@')
    .replace(/\(at\)/gi, '@');
}
```

- **extract:** refang sonrası aday bul
- **display:** `IocCandidate.display` = orijinal `text.slice(start, end)` (defang korunur)

ioc-extractor'ın en değerli parçası; tüm kütüphane alınmadan uygulanabilir.

---

## 7. Classify vs Extract Birleşimi

`detectIoc` (`src/core/ioc/detect.ts`) kalır; domain/email doğrulama **paylaşılan modülden** import edilir:

```
src/core/ioc/validate/
  domain.ts      # isRegistrableDomain (tldts)
  email.ts       # isEmailToken
  url.ts         # isLikelyHttpUrl (mevcut)
  ip.ts          # isPublicRoutableIp (mevcut)
  file.ts        # isFileHashToken (mevcut)
```

Böylece popup'ta `example.com` ve sayfada aynı string aynı sonucu verir.

**Email classify:** `detectIoc` sırasına email kontrolü eklenebilir (şu an yok; `kind` union'a `email` eklenmesi breaking change — ayrı karar).

---

## 8. Hedef Dosya Ağacı

```
src/core/ioc/
  detect.ts                    # classify (mevcut, validate import)
  detect.test.ts
  normalize.ts                 # refang — YENİ
  validate/
    domain.ts                  # tldts — YENİ
    email.ts                   # YENİ
    index.ts
  extract/
    types.ts                   # IocExtractor arayüzü — YENİ
    collect-ranges.ts          # orchestrator — YENİ
    collect-ranges.test.ts     # golden cases — YENİ
    registry.ts                # DEFAULT_EXTRACTORS — YENİ
    email.ts
    url.ts
    ip.ts
    domain.ts
    file.ts
    patterns.ts                # paylaşılan regex sabitleri
  patterns/
    ip.ts                      # IPV4_OCTET, COMBINED_IP_RE (state.ts'den taşınır)

src/shared/
  text-ranges.ts               # URL/hash — geçişte incelir; sonunda extract'e delegasyon

src/content/
  content-scan.ts              # collectIocRanges → core/ioc/extract delegasyonu
  state.ts                     # IocRange tipi kalır; regex'ler taşınır
  observe.ts                   # prefilter registry'den türetilir
  page-ioc.ts                  # isDomainCandidate → validate/domain kullanır
```

---

## 9. Aşamalı Geçiş (4 Faz)

### Faz 1 — Davranış düzeltme (minimal diff) ⬅ önce bu

**Hedef:** Bug'ları çöz; yapıyı henüz tam refactor etme.

- [ ] `npm install tldts`
- [ ] `src/core/ioc/validate/domain.ts` — `isRegistrableDomain()`
- [ ] `collectIocRanges` içinde:
  - [ ] Email aralıklarını **en başta** işaretle (occupied; badge opsiyonel)
  - [ ] Domain için `afterCh === '@'` kontrolü
  - [ ] `isDomainCandidate` yerine/yanında `isRegistrableDomain`
- [ ] `src/core/ioc/extract/collect-ranges.test.ts` — golden testler
- [ ] Mevcut testler yeşil

**Test senaryoları (minimum):**

| Girdi | Beklenen domain badge |
|-------|----------------------|
| `visit example.com today` | `example.com` ✓ |
| `berkay.uymaz@gmail.com` | yok |
| `user.name@example.com` | yok |
| `admin@sub.example.com` | yok |
| `readme.txt` | yok |
| `report.pdf` | yok |
| `sub.example.co.uk` | `sub.example.co.uk` ✓ |
| `https://evil.com/x` | URL badge; ayrı `evil.com` domain badge yok |

**Tahmini dokunuş:** 4–6 dosya, ~150–250 satır.

---

### Faz 2 — Extractor registry refactor

**Hedef:** `collectIocRanges` orchestrator; tür başına dosya.

- [ ] `src/core/ioc/extract/types.ts`
- [ ] `src/core/ioc/extract/registry.ts`
- [ ] Her tür için extractor dosyası (email, url, ip, domain, file)
- [ ] `content-scan.ts` → `import { collectIocRanges } from '@/core/ioc/extract/collect-ranges'`
- [ ] `DOMAIN_TEXT_RE`, `COMBINED_IP_RE` → `patterns/`
- [ ] `textNodeMayContainIoc` → registry `prefilterPattern` birleşimi

**Kabul kriteri:** Faz 1 testleri değişmeden geçer; davranış regresyonu yok.

---

### Faz 3 — Classify / extract validate birleşimi

**Hedef:** `detectIoc` paylaşılan validate kullanır.

- [ ] `detect.ts` domain dalında `isRegistrableDomain`
- [ ] Popup batch paste için `collectIocRanges` kullanımı değerlendirilir (`src/ui/popup/scan/`)
- [ ] `isDomainCandidate` deprecated → `validate/domain`

---

### Faz 4 — Yeni IoC türleri ve UI genişlemesi

**Hedef:** CVE, ASN, email badge vb.

- [ ] `ContentIocKind` union genişletme
- [ ] Badge attr stratejisi: generic `data-vt-ioc-kind` / `data-vt-ioc-value` (opsiyonel refactor)
- [ ] `scannable: false` türler için panel UX (bilgi-only)
- [ ] Ayarlar: `vtContentIocTypes: ('ip'|'domain'|'url'|'file'|...)[]`
- [ ] Orchestrator / VT scan — yalnızca `scannable: true`

---

## 10. Dosya Etki Matrisi (yeni tür eklerken)

| Dosya | Faz 1 | Faz 2 | Faz 4 (yeni tür) |
|-------|-------|-------|------------------|
| `core/ioc/extract/<kind>.ts` | — | ✓ | ✓ yeni |
| `core/ioc/extract/registry.ts` | — | ✓ | ✓ kayıt |
| `core/ioc/validate/<kind>.ts` | domain | ✓ | opsiyonel |
| `core/ioc/detect.ts` | — | — | classify |
| `content/state.ts` | — | tip/regex taşınır | kind union |
| `content/page-ioc.ts` | validate | — | badge meta |
| `content/observe.ts` | email occupied | prefilter | — |
| `services/scan/orchestrator.ts` | — | — | scannable guard |
| `i18n/messages/*.ts` | — | — | yeni tür etiketleri |

---

## 11. Bağımlılık Kararları

| Seçenek | Al | Alma |
|---------|-----|------|
| **tldts** | Domain/email TLD doğrulama, `co.uk`, güncel PSL | — |
| **ioc-extractor** (tam paket) | Refang fikirleri | Ağır TLD regex, email/domain overlap yok |
| **text2ioc** | Mimari referans (Python) | Doğrudan kullanım (extension JS) |
| **Kendi registry** | Tam kontrol, WXT bundle | Bakım yükü |

Öneri: **tldts + kendi extractor registry + küçük refang modülü**.

---

## 12. Test Stratejisi

### 12.1 Unit — `collect-ranges.test.ts`

Fixture tablosu (`it.each`):

- Email edge cases
- Dosya uzantıları
- `co.uk`, `github.io` (private suffix — `allowPrivateDomains: true`)
- Defang URL/domain
- Çakışma: URL içinde IP, email içinde domain-benzeri local-part

### 12.2 Unit — `detect.test.ts`

Domain case'leri `isRegistrableDomain` ile uyumlu olmalı.

### 12.3 Manuel — content script

- [ ] Gmail / Outlook benzeri sayfada email ortasına badge yok
- [ ] GitHub README `.md` / `.json` dosya adlarında gereksiz badge yok
- [ ] SOC blog yazısında karışık IoC doğru
- [ ] Badge limiti (`MAX_BADGES = 120`) çalışıyor
- [ ] Kara liste (`vtDomainBadgeBlacklist`) etkilenmiyor

---

## 13. Riskler ve Geri Alma

| Risk | Azaltma |
|------|---------|
| `tldts` bundle büyümesi | Yalnızca `getDomain` import; tree-shaking; `tldts-experimental` |
| `co.uk` regresyonu | PSL test case'leri |
| Performans (her adayda tldts) | validate yalnızca regex eşleşmesi sonrası; ~μs seviyesi |
| Yeni tür breaking change | `ContentIocKind` aşamalı; `scannable` flag |
| Faz 2 refactor regresyonu | Faz 1 golden testleri korunur |

Geri alma: Faz 1 izole commit; Faz 2 ayrı branch/PR.

---

## 14. Ürün Kararları (uygulama öncesi netleştir)

Aşağıdakiler kod yazılmadan önce karar verilmeli:

1. **Email badge:** Sayfada email için badge gösterilecek mi, yoksa yalnızca domain/IP/URL/hash mi?
2. **Email tıklanınca:** VT domain taraması mı (`gmail.com`), yoksa scan yok mu?
3. **`detectIoc` kind union:** `email` eklenecek mi (popup'ta email satırı)?
4. **Private suffix:** `github.io`, `blogspot.com` badge — `allowPrivateDomains: true` (önerilir, SOC için).
5. **Defang:** Faz 1'de mi Faz 2'de mi?

Önerilen varsayılanlar:

- Email: occupied only, **badge yok** (Faz 1)
- Private suffix: **açık**
- Defang: **Faz 2** (refang modülü ile birlikte)

---

## 15. Uygulama Sırası Özeti

```
Faz 1 (1–2 PR)
  tldts + email occupied + domain PSL validate + testler

Faz 2 (1 PR)
  extractor registry + dosya taşıma + davranış parity

Faz 3 (1 PR)
  detectIoc validate birleşimi

Faz 4 (tür başına PR)
  cve, asn, email badge, ayarlar, UI
```

---

## 16. Referanslar

- Mevcut kod: `src/content/content-scan.ts` (`collectIocRanges`)
- Mevcut classify: `src/core/ioc/detect.ts`
- Public Suffix List: https://publicsuffix.org/
- tldts: https://github.com/remusao/tldts
- text2ioc (pipeline referansı): https://github.com/juanmcristobal/text2ioc
- ioc-extractor (SOC regex referansı): https://github.com/ninoseki/ioc-extractor

---

## 17. Tamamlandığında

- [ ] Bu dosyayı sil veya `docs/` altına arşivle
- [ ] `docs/GIRIS.md` veya ilgili teknik dokümana kalıcı özet ekle (isteğe bağlı)
- [ ] README'de IoC tespit mimarisine kısa atıf (isteğe bağlı)
