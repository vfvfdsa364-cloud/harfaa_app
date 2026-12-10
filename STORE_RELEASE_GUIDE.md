# دليل رفع تطبيق حرفة HARFAA على غوغل بلاي وآبل ستور (مع ميزة القفز الفوري)

تم تجهيز المشروع برمجياً بالكامل ليعمل بنظام **القفز الفوري للطلبات** عبر ثلاث قنوات متوازية:
- **أندرويد (Google Play):** إشعارات `FCM HTTP v1` عالية الأولوية + شاشة القفز فوق القفل (`IncomingOrderActivity` عبر `Full-Screen Intent` + `WakeLock` + رنة واهتزاز + خيار الظهور فوق التطبيقات واستثناء البطارية).
- **آيفون (Apple App Store):** مشروع `iOS` أصلي جاهز في مجلد `ios/` يعتمد على `APNs HTTP/2` بمستوى `time-sensitive` + زر موافقة سريع من شاشة القفل + ملف الخصوصية الإلزامي `PrivacyInfo.xcprivacy`.
- **الويب (PWA):** إشعارات `Web Push (VAPID)` وتنبيهات فورية داخل المتصفح.

---

## أولاً: إعداد متغيرات البيئة في Vercel (للخادم فقط)

أضف المتغيرات التالية داخل **Vercel → Project Settings → Environment Variables** (في بيئة `Production`، بدون أي بادئة `VITE_`):

### 1. قناة أندرويد (Firebase Cloud Messaging HTTP v1)
1. افتح [Firebase Console](https://console.firebase.google.com/) وأنشئ مشروعاً لتطبيق `com.harfaa.app`.
2. أضف تطبيق Android بمعرّف الحزمة `com.harfaa.app` وحمّل ملف `google-services.json`.
3. ضع الملف داخل المجلد: `android/app/google-services.json` (لا ترفعه في مستودع عام).
4. من **Project Settings → Service Accounts → Generate new private key**، انسخ القيم التالية إلى Vercel:
   - `FCM_PROJECT_ID`
   - `FCM_CLIENT_EMAIL`
   - `FCM_PRIVATE_KEY` (المفتاح الكامل بصيغة PEM)

### 2. قناة آيفون (Apple APNs HTTP/2)
1. افتح [Apple Developer](https://developer.apple.com/account/) → **Certificates, Identifiers & Profiles → Keys**.
2. أنشئ مفتاحاً جديداً مع تفعيل **Apple Push Notifications service (APNs)** وحمّل ملف `.p8`.
3. أضف القيم التالية إلى Vercel:
   - `APNS_TEAM_ID` (معرّف الفريق المكوّن من 10 أحرف)
   - `APNS_KEY_ID` (معرّف المفتاح المكوّن من 10 أحرف)
   - `APNS_PRIVATE_KEY` (محتوى ملف `.p8` كاملاً)
   - `APNS_BUNDLE_ID=com.harfaa.app`
   - `APNS_ENV=production`

---

## ثانياً: تجهيز ورفع نسخة أندرويد على Google Play

1. **توقيع الإصدار (Keystore):**
   - أنشئ مفتاح التوقيع (`harfaa-release.jks`) واحفظ بياناته في متغيرات البناء المحلية أو GitHub Secrets فقط:
     `HARFAA_KEYSTORE`, `HARFAA_STORE_PASSWORD`, `HARFAA_KEY_ALIAS`, `HARFAA_KEY_PASSWORD`.
2. **تحديث بصمة الروابط العميقة (`App Links`):**
   - بعد تفعيل **Play App Signing** في Google Play Console، انسخ بصمة `SHA-256` وضَعها في `public/.well-known/assetlinks.json`.
3. **بناء حزمة المتجر (`.aab`):**
   ```bash
   cd android
   ./gradlew bundleRelease
   ```
   ستجد ملف المتجر جاهزاً في:
   `android/app/build/outputs/bundle/release/app-release.aab`
4. **إقرارات Google Play Console المهمة:**
   - **Data Safety:** التصريح بجمع رقم الهاتف والموقع الجغرافي الدقيق لوظيفة مطابقة الطلبات فقط (بدون بيع أو تتبع إعلاني)، مع ربط صفحة الخصوصية `https://www.harfaa.com/privacy`.
   - **إذن `USE_FULL_SCREEN_INTENT`:** عند السؤال في Play Console، وضّح أن التطبيق يرسل تنبيهات طلبات عاجلة للكابتن تتطلب استجابة فورية (وقت حقيقي) لقبول أو رفض طلب الزبون.
   - **إذن `SYSTEM_ALERT_WINDOW`:** اختياري يفعّله الكابتن بنفسه من بطاقة «ميزة القفز الفوري للطلبات» داخل التطبيق ليقفز الطلب فوق التطبيقات الأخرى.
   - **حساب مراجعة جوجل:** يمكن تفعيل `/review` مؤقتاً عبر `REVIEW_PASSWORD` في Vercel أثناء فترة المراجعة فقط، ثم تفريغ المتغير بعد القبول.

---

## ثالثاً: تجهيز ورفع نسخة آيفون على Apple App Store

1. **تحديث Universal Links:**
   - استبدل `REPLACE_WITH_APPLE_TEAM_ID` داخل `public/.well-known/apple-app-site-association` بمعرّف فريق آبل الحقيقي (`Team ID`)، ثم انشر الموقع ليتحقق نظام iOS تلقائياً من الرابط `https://www.harfaa.com/.well-known/apple-app-site-association`.
2. **توليد مشروع Xcode على جهاز macOS:**
   ```bash
   cd ios
   xcodegen generate
   open Harfaa.xcodeproj
   ```
3. **إعدادات التوقيع والقدرات في Xcode:**
   - اختر هدف `Harfaa` → تبويب **Signing & Capabilities**.
   - حدّد فريقك (`Team`) وتأكد من تفعيل القدرات التالية (مضمّنة بالفعل في `Harfaa.entitlements`):
     - **Push Notifications**
     - **Time Sensitive Notifications**
     - **Associated Domains** (`applinks:harfaa.com` و `applinks:www.harfaa.com`)
     - **Background Modes → Remote notifications**
   - أضف أيقونة التطبيق (`AppIcon` 1024×1024 من `public/icon-512.png` بدون شفافية).
4. **الأرشفة والرفع إلى App Store Connect:**
   - اختر **Product → Archive** ثم **Distribute App → App Store Connect**.
   - في **App Review Notes** وضّح للمراجع:
     - أن التطبيق يربط الزبائن بالكباتن والحرفيين في الوقت الفعلي.
     - أن إشعارات `Time-Sensitive` مخصصة لتنبيه الكابتن فوراً بوجود طلب جديد عاجل.
     - زوّد المراجع برقم اختبار وملاحظات الدخول حسب الحاجة.
