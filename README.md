#  Multi-Store Stock — Çoklu Mağaza Stok ve Personel Yönetim Sistemi

Tek bir mağaza değil, **mağaza zincirleri ve şubeler** üzerinden çalışan; stok takibi, satış (POS), şubeler arası sevkiyat, personel vardiya takibi ve QR/barkod ile ürün işlemlerini tek panelden yöneten bir yönetim sistemi. Admin her mağazaya, her şubeye ve tüm verilere erişebilirken, çalışanlar sadece kendi şubelerine özel sadeleştirilmiş bir panel görür.

## İçindekiler

- [Genel Bakış](#genel-bakış)
- [Özellikler](#özellikler)
- [Teknoloji Yığını](#teknoloji-yığını)
- [Proje Yapısı](#proje-yapısı)
- [Kurulum](#kurulum)
- [Ortam Değişkenleri (.env)](#ortam-değişkenleri-env)
- [İlk Admin Hesabını Oluşturma](#i̇lk-admin-hesabını-oluşturma)
- [Kimlik Doğrulama Akışı](#kimlik-doğrulama-akışı)
- [API Endpoint'leri](#api-endpointleri)
- [Roller ve Yetkiler](#roller-ve-yetkiler)
- [Yol Haritası](#yol-haritası)

## Genel Bakış

Sistem, admin ve çalışan olmak üzere iki farklı arayüz sunar:

- **Admin paneli** (`admin_pages/`) — mağazalar, şubeler, personel, ürünler, stok, satışlar, sevkiyatlar ve vardiyalar üzerinde tam yetki.
- **Çalışan paneli** (`employee_pages/`) — kendi şubesinin stoku, gelen sevkiyatları barkod ile teslim alma, vardiya giriş/çıkışı gibi sadeleştirilmiş işlemler.

Giriş ekranı özel bir canvas tabanlı "yanan kağıt" animasyonu ve interaktif masa lambası ile karşılar (`burn.js`).

## Özellikler

-  **Çoklu mağaza / çoklu şube** desteği — farklı kategorilerde çalışan mağaza zincirlerini tek sistemden yönetme
-  **Stok takibi** — şube bazlı canlı stok görünümü, düşük stok uyarıları, stok hareketi geçmişi
-  *Satış (POS)** — ürün satışı, otomatik vergi/indirim hesaplama, satış geçmişi
-  **Şubeler arası sevkiyat** — sevkiyat oluşturma, yola çıkarma, barkod ile teslim alma, eksik/tamamlanan durumu takibi
-  **Personel yönetimi** — çalışan ekleme, şubeye atama, maaş bilgisi
-  **Vardiya takibi** — giriş/çıkış saatleri, aktif vardiya sayacı
-  **İki farklı giriş yöntemi** — admin için şifre ile direkt giriş, çalışan için e-posta OTP (tek kullanımlık kod) ile giriş
-  **Dashboard** — günlük satış, gelir, düşük stok sayısı, aktif vardiya sayısı özeti

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Backend | Node.js, Express |
| Veritabanı | Microsoft SQL Server (`mssql`) |
| Kimlik doğrulama | JWT (`jsonwebtoken`), `bcrypt` (şifre hash'leme) |
| E-posta (OTP) | Nodemailer (Gmail) |
| Frontend | Vanilla HTML / CSS / JavaScript |

## Proje Yapısı

```
multi-store-stock/
├── admin_pages/          # Admin paneli sayfaları
│   ├── admin.js          # Ortak API/auth/UI yardımcı fonksiyonları
│   ├── admin.css
│   ├── dashboard.html
│   ├── stores.html
│   ├── employees.html
│   ├── products.html
│   ├── categories.html
│   ├── stock.html
│   ├── sales.html
│   ├── shipments.html
│   └── shifts.html
├── employee_pages/        # Çalışan paneli
│   ├── emp.js
│   ├── emp.css
│   └── index.html
├── pages/
├── index.html             # Giriş ekranı
├── login.html
├── script.js
├── burn.js                # Giriş ekranı animasyonu
├── style.css
├── server.js               # Express API sunucusu
├── create_admin.js         # İlk admin hesabını oluşturan script
├── package.json
├── .env                    # Ortam değişkenleri (repoya dahil değil)
└── .env.example             # Örnek şablon
```

## Kurulum

1. Bağımlılıkları yükleyin:

```bash
npm install
```

2. `.env` dosyasını oluşturun (bkz. [Ortam Değişkenleri](#ortam-değişkenleri-env)).

3. SQL Server üzerinde veritabanını ve gerekli tabloları oluşturun (`users`, `stores`, `branches`, `employees`, `products`, `categories`, `stock_movements`, `sales`, `sale_items`, `shipments`, `shipment_items`, `shifts`, `otp_codes` ve `v_stock_by_branch` view'ı).

4. Sunucuyu başlatın:

```bash
node server.js
```

Varsayılan olarak `http://localhost:3000` adresinde çalışır.

## Ortam Değişkenleri (.env)

Kök dizinde bir `.env` dosyası oluşturun (`.env.example` şablon olarak kullanılabilir):

```env
DB_SERVER=localhost
DB_DATABASE=sukran_stok
DB_USER=
DB_PASSWORD=

JWT_SECRET=

GMAIL_USER=
GMAIL_APP_PASSWORD=

PORT=3000

# create_admin.js için (opsiyonel)
INITIAL_ADMIN_PASSWORD=
INITIAL_ADMIN_EMAIL=
```

> `GMAIL_APP_PASSWORD`, normal Gmail şifreniz değil, Google hesabınızda oluşturduğunuz bir **uygulama şifresidir** (2 adımlı doğrulama gerektirir).

## İlk Admin Hesabını Oluşturma

Veritabanı hazır olduktan ve `.env` doldurulduktan sonra:

```bash
node create_admin.js
```

Bu script, `.env` içindeki `INITIAL_ADMIN_PASSWORD` değerini (belirtilmemişse varsayılan bir şifreyi) kullanarak `admin` kullanıcı adıyla bir yönetici hesabı oluşturur. **Güvenlik için ilk girişten sonra bu şifreyi değiştirmeniz önerilir.**

## Kimlik Doğrulama Akışı

İki farklı giriş yöntemi vardır:

1. **Admin / yönetici girişi** — kullanıcı adı + şifre ile doğrudan `/api/login` üzerinden giriş yapılır, 8 saat geçerli bir JWT token alınır.
2. **Çalışan girişi (OTP)** — kullanıcı adı gönderilir (`/api/login/request-otp`), sisteme kayıtlı e-posta adresine 6 haneli, 2 dakika geçerli bir kod gönderilir; kod doğrulandığında (`/api/login/verify-otp`) token verilir.

Token, sonraki tüm isteklerde `Authorization: Bearer <token>` header'ı ile gönderilir.

## API Endpoint'leri

| Endpoint | Method | Açıklama |
|---|---|---|
| `/api/login` | POST | Admin/yönetici girişi |
| `/api/login/request-otp` | POST | Çalışan girişi — OTP kodu iste |
| `/api/login/verify-otp` | POST | OTP kodunu doğrula |
| `/api/dashboard` | GET | Günlük özet (satış, gelir, düşük stok, aktif vardiya) |
| `/api/stores` | GET/POST/PUT | Mağazalar |
| `/api/branches` | GET/POST | Şubeler |
| `/api/employees` | GET/POST/PUT | Personel |
| `/api/categories` | GET/POST | Ürün kategorileri |
| `/api/products` | GET/POST/PUT | Ürünler |
| `/api/stock` | GET | Şube bazlı stok görünümü |
| `/api/stock/movement` | POST | Stok hareketi (giriş/çıkış/iade) kaydı |
| `/api/sales` | GET/POST | Satışlar |
| `/api/shipments` | GET/POST | Sevkiyatlar |
| `/api/shipments/:id` | GET | Sevkiyat detayı (kalemler dahil) |
| `/api/shipments/:id/dispatch` | POST | Sevkiyatı yola çıkar |
| `/api/shipments/:id/scan` | POST | Teslim alırken barkod okut |
| `/api/shipments/:id/complete` | POST | Sevkiyatı tamamla / eksik bildir |
| `/api/shifts` | GET | Vardiya listesi |
| `/api/shifts/clock-in` | POST | Vardiya girişi |
| `/api/shifts/clock-out/:id` | POST | Vardiya çıkışı |
| `/api/shifts/my-clock-out` | POST | Kendi vardiyanı kapat |
| `/api/shifts/my-shift` | GET | Aktif vardiyam |
| `/api/me` | GET | Kendi profil bilgim |
| `/api/my-stock` | GET | Kendi şubemin stoku |
| `/api/my-shipments` | GET | Kendi şubeme gelen sevkiyatlar |

## Roller ve Yetkiler

| Rol | Yetki |
|---|---|
| `admin` | Tüm mağaza, şube, personel, ürün, stok, satış ve sevkiyat işlemlerine tam erişim |
| `employee` | Sadece kendi şubesine ait stok görünümü, sevkiyat teslim alma ve vardiya işlemleri |

Yetki kontrolü, JWT içindeki `role` alanına göre `adminOnly` middleware'i ile sağlanır.

## Yol Haritası

- [ ] Veritabanı şeması (SQL script) repoya eklenmesi
- [ ] QR/barkod okuma arayüzünün (kamera entegrasyonu) dokümante edilmesi
- [ ] Ekran görüntüleri eklenmesi
- [ ] Aylık/yıllık kazanç raporlama ekranı
- [ ] Çoklu dil desteği
