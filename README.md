# Sesli Sohbet (Ultra Hafif & Vercel Uyumlu)

Arkadaşınla tarayıcıdan minimum bellek ve sıfır gereksiz yük ile konuşabilmen için hazırlanmış P2P (WebRTC) sesli sohbet uygulaması.

- **Sıfır framework, sıfır build adımı, sıfır `npm` bağımlılığı**
- Ses doğrudan iki tarayıcı arasında (P2P Opus) taşınır; sunucudan ses geçmez.
- Toplam ön yüz boyutu ~58 KB ham (gzip ile ~14 KB, sıfır framework).
- Yazılı mini sohbet WebRTC DataChannel üzerindedir (sunucuya gitmez).
- Görüşme bitince mikrofon, `AudioContext`, `RTCPeerConnection` ve zamanlayıcılar tamamen temizlenir.

## Vercel'e Yükleme (1 Dakika)

1. Bu klasörü GitHub'a yükle veya bilgisayarından Vercel CLI ile gönder:
   ```bash
   npx vercel --prod
   ```
2. Hiçbir ortam değişkeni gerekmez! **Otomatik mod** sayesinde:
   - Ayarsız Vercel'de **PeerJS Bulut** sinyallemesi ile anında çalışır.
   - İstersen Vercel'e ücretsiz **Upstash Redis** (`UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN`) bağlarsan otomatik olarak kendi `/api/signal` sunucuna geçer (dış sinyalleme hiç kullanılmaz).
   - İnternet kısıtlıysa **Manuel (Sunucusuz Kod Paylaş)** modu ile kopyala-yapıştır SDP ile doğrudan bağlanabilirsiniz.

## Bilgisayarda Çalıştırma (Test)

```bash
node server.js
```

Tarayıcıda `http://localhost:3000` adresini aç. (Yerel modda otomatik olarak kendi `/api/signal` sunucusu kullanılır.)

## Kısayollar

- `M`: Mikrofonu aç / kapat
- `D`: Karşı sesi sustur / aç
- `Space` (Bas-Konuş açıkken): Basılı tutarak konuş

## Mobil Veri / CGNAT İpucu

İki taraf da katı mobil operatör / CGNAT arkasındaysa P2P doğrudan delme bazen başarısız olabilir. Böyle bir durumda **Gelişmiş Ayarlar → Özel TURN Sunucusu** bölümüne ücretsiz bir TURN sunucusu (ör. Cloudflare Calls / Metered) ekleyebilirsiniz.
