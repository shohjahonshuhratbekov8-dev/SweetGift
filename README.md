# SweetGift

SweetGift — o‘zbek tilidagi ko‘p sotuvchili tortlar va sovg‘alar do‘koni. Loyiha Node.js 22.13 yoki yangiroq versiyada ishlaydi.

## Ishga tushirish

PowerShell’da loyiha papkasidan quyidagilarni bajaring:

```powershell
node server.js setup-admin
node server.js
```

Birinchi buyruq admin hisobini yaratadi va tasodifiy parolni terminalda ko‘rsatadi. Bu buyruqni bir marta bajaring. Ikkinchi buyruqdan so‘ng brauzerda [SweetGift](http://127.0.0.1:3000) ni oching.

## Buyurtma jarayoni

- **Admin** pastki menyudagi «Sotuvchi va admin paneli» orqali kiradi. «Sotuvchilar» bo‘limidan hisob yaratadi. Shu bo‘limda oxirgi kirish, kirish tarixi hamda yetkazilgan buyurtmalar summasi ko‘rinadi.
- **Sotuvchi** admin bergan login va parol bilan o‘sha sahifadan kiradi. «Mahsulotlar» orqali o‘z mahsulotini rasmi bilan joylaydi, tahrirlaydi yoki katalogdan yashiradi.
- **Mijoz** katalogdan mahsulot tanlaydi va buyurtma beradi. Bir savatda bir nechta sotuvchining mahsuloti bo‘lsa, har bir sotuvchi o‘z qismini ko‘radi. Admin barcha qismlarni ko‘radi. Mijoz holatni buyurtma bergan brauzerdagi «Buyurtmalarim» sahifasidan kuzatadi.
- Buyurtma paneli ochiq bo‘lganda ro‘yxat taxminan har besh soniyada yangilanadi. Sotuv summasi «Yetkazildi» holatidagi mahsulotlar hisobidan chiqadi.

## Fayllar

| Yo‘l | Vazifasi |
| --- | --- |
| `sweetgift.html` | Saytning kirish sahifasi |
| `css/style.css` | Sayt va panellar dizayni |
| `js/app.js` | Vitrina, savat, buyurtma va panellar |
| `js/products.js` | Boshlang‘ich katalog |
| `server.js` | Hisoblar, rollar, buyurtmalar va SQLite ma’lumotlar bazasi |
| `assets/images/` | ImageGen yaratgan vitrina va katalog suratlari |
| `data/sweetgift.sqlite` | Birinchi ishga tushishda yaratiladigan baza |

Server mahalliy manzilda ishlaydi. To‘lov usullari yetkazilganda naqd to‘lash va operator bilan kelishishdan iborat.
