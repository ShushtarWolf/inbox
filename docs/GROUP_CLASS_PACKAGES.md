# کلاس گروهی باشگاه (پکیج / `PackageDraft`)

مالک باشگاه یک **کلاس گروهی** می‌سازد: عنوان، زمین، مربی (اختیاری)، ظرفیت، قیمت کامل، بازه تاریخ، روز و ساعت. سپس بازیکن‌های از پیش معرف‌شده را با **مبلغ و روش پرداخت جدا** اضافه می‌کند. جای‌های خالی با **قیمت کامل** برای رزرو خودِ ورزشکار باز می‌ماند.

## فلگ محصول

- `PACKAGES_ENABLED` و `NUXT_PUBLIC_PACKAGES_ENABLED` هر دو `true` (پیش‌فرض: خاموش)
- UI: `/owner/packages`

## ساخت و انتشار

| ورودی | توضیح |
|--------|--------|
| `courtFee` + `clubProfit` + `coachFee` (هر سانس) + `discount` | قیمت زمین، سود ثابت باشگاه و دستمزد مربی برای هر سانس؛ **تخفیف فقط روی زمین**؛ قیمت صندلی = تعداد سانس × (زمین پس از تخفیف + سود باشگاه + دستمزد مربی) |
| `coachId` | مربی تأییدشدهٔ سامانه، یا مربی فعال همین باشگاه حتی اگر تأیید عمومی نداشته باشد |
| `players[]` | هر ردیف: `guestName`, `guestMobile`, `price?`, `paymentMethod` (`IPG` \| `CASH`), `paymentStatus` (فقط نقد), `seatKind` (`OPEN` آزاد \| `STUDENT` دانشجو). برای **دانشجو** بدون `price`، اگر ورزشکار عضویت تأییدشده (کارت دانشجویی) داشته باشد درصد تخفیف **فقط روی سهم زمین** اعمال می‌شود — دستمزد مربی دست‌نخورده می‌ماند. رزرو خودِ ورزشکار هم همین قانون را دارد. |

API اصلی: `POST /api/owner/packages` با `publish: true`.  
افزودن بعد از ساخت: `POST /api/owner/packages/:id/seats` با `{ players: [...] }`.

## پرداخت هر نفر

| روش | رفتار |
|-----|--------|
| **لینک (IPG)** | `PackageBooking` + `Payment` با `PENDING_ONLINE`؛ لینک از `receiptUrlForPackageBooking`؛ تأیید فقط از checkout/callback |
| **نقد — هنوز نگرفته** | `PAY_AT_CLUB`، رزرو `PENDING` تا ثبت دستی مالک |
| **نقد — همین الان** | `PAID` + `CASH`، رزرو `CONFIRMED` — **بدون** ورود به کیف پول ورزشکار |

ثبت نقد میز: `POST /api/owner/package-bookings/:id/mark-paid`. لینک آنلاین از این مسیر تأیید **نمی‌شود**.

## پول (خلاصه)

- نقد کیف را شارژ نمی‌کند؛ تسویه باشگاه از rail مرتبط با `method=CASH`.
- IPG: شارژ کیف + برداشت همان لحظه (wallet-first)، سپس تسویه باشگاه با lock تا `startDate`.
- لغو صندلی پرداخت‌شده: یک‌بار `refundPaymentForCancellation` به کیف (IPG/کیف)؛ نقد مسیر desk-return.
- برداشت بانکی فقط از درخواست تسویه SHEBA.

## گزارش مالک

`GET /api/owner/finance` — هر `PackageBooking` یک ردیف با `packageSeatKind`, `coachName`, `coachFee`, مبلغ همان نفر.

## مهاجرت‌های DB (additive)

| Migration | محتوا |
|-----------|--------|
| `20260829173000_class_packages_safety` | وضعیت پکیج، holds زمین |
| `20261204120000_package_coach_fee` | `PackageDraft.coachFee` |
| `20261206153000_package_court_fee` | `PackageDraft.courtFee` |
| `20261221160000_package_club_profit` | `PackageDraft.clubProfit` |
| `20261204133000_package_seat_kind` | `PackageBooking.seatKind` (STUDENT \| OPEN) |

**Rollback:** حذف ستون‌ها فقط در محیط dev؛ production بدون دستور صریح rollback نزنید.