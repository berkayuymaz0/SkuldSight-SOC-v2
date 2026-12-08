# Sürüm Notları

## 2.3.2

Modül bazlı 16-agent review bulgularının P0→P3 uygulama turu.

### Güvenlik / stuck-UI
- IPv4-compatible IPv6 (`::127.0.0.1` vb.) private bypass kapandı
- Content connect-throw ve options dashboard loading race düzeltildi
- Permalink userinfo reddi, whitelist host spoof koruması, USOM private IP assert, defang prefilter

### Scan / UX
- Phase B `error_finish` finalize; mid-stream hero/peer güncelleme
- Hydrate / merge / finalize kart sözleşmesi; abuse.ch pending early return
- Toast süresi, boot `.catch`, content badges fail-closed

### Performans / kalite
- Occupied ranges O(log k); refang O(n); lazy options dashboard; page-ioc summary decouple
- CSV Cf/BOM koruması; wire şema sıkılaştırma; history trim kota
- Docs drift (GIRIS, ADR-002, DEPOLAMA, allFrames, ProtocolMap vb.)

### Test
- `tsc --noEmit` temiz; Vitest 1155 test yeşil
