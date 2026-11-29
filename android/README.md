# غلاف أندرويد لحرفة — جاهز لمتجر Play

يفتح https://www.harfaa.com ، ويطلب الموقع والإشعار، وفيه Play Integrity جاهز للاستدعاء.

## فتح المشروع

1. ثبّت Android Studio.
2. File > Open واختر مجلد `android/`.
3. انتظر تحميل Gradle.
4. وصّل هاتف أو شغّل محاكي، ثم Run.

## مصدر التعديل

التعديل يأتي من Google AI Studio أو من هنا. الطرفان يدفعان إلى فرع `main` في GitHub. فيرسل ينشر الموقع تلقائياً من هذا الفرع. بناء المتجر ورفعه يبقى من عندك، ولا يُستبدل رفعك.

## Play Integrity

الدالة `requestIntegrity(nonce)` في `MainActivity` جاهزة. السيرفر يولّد الـ nonce، والتطبيق يرسل التوكن، والسيرفر يتحقق عند Google. لا تستدعِها قبل تجهيز Cloud project.
