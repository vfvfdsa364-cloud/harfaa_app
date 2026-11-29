# واجهة برمجة حرفة

هذه الواجهة للاستخدام من داخل التطبيق. ليست واجهة REST عامة لطرف ثالث. الاستدعاء يتم عبر دوال الخادم في TanStack Start: `اسم_الدالة({ data })`. أغلب الدوال `POST`. الحمولة تُفحص في `inputValidator` قبل التنفيذ، والخطأ يُرجع كنص عربي.

لا تستدعِ هذه الدوال من خارج التطبيق. المعرّف الداخلي للدالة يتغير مع البناء.

## قواعد مشتركة

| الحقل | القاعدة |
|---|---|
| `phone` | رقم عراقي `07` ثم 9 أرقام. المسافات تُحذف. |
| `deviceKey` | مفتاح الجهاز، 43 إلى 128 حرفاً من `A-Za-z0-9_-`. |
| معرّف الطلب | يبدأ بـ `r` ثم 4 إلى 24 حرفاً أو رقماً. مثال حي: `r…`. |
| الجلسة | بعد `confirmAccess` تُفتح جلسة 12 ساعة في كعكة `harfaa-account`. الجهاز يُربط بالمفتاح. |
| فريق حرفة | دوال اللوحة تتطلب جلسة فريق حرفة. كلمة المرور لا تُعاد في الرد. |
| الإحداثيات | خط عرض وخط طول رقميان. الرادار يبحث ضمن 30 كم فقط. |

الهاتف هو مفتاح الحساب. البريد يُرسل مع طلب انضمام الزبون ولا يفتح الجلسة وحده.

## مسارات HTTP

هذان المساران فقط يُستدعيان بعنوان مباشر.

### `POST /pay/zaincash/notify`

إشعار بوابة زين كاش. الجسم JSON:

```json
{ "webhook_token": "…" }
```

الرد: `{ "success": true }` أو `{ "success": false }` مع حالة HTTP من نتيجة التحقق. رمز فارغ يعيد `400`.

### `GET /tiles/$z/$x/$y`

بلاطة خريطة. `z` من 11 إلى 17. الرد صورة `png` أو `jpeg` مع تخزين يوم واحد. خارج النطاق `400`. تعذّر المصدر `502`.

## الانضمام والحساب

الملف: `src/lib/access.ts`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `requestAccessCode` | `phone`, `purpose` (`customer` أو `captain`), `name`, `deviceKey`, واختياري `code`, `email`, `address` | يحفظ طلب الانضمام. للزبون البريد إجباري وصيغته `name@host`. الرقم يبقى مفتاح الموافقة. |
| `deskStatus` | `phone`, `purpose`, `deviceKey` | `wait` إن لم يطابق الجهاز، `pending` قبل الموافقة، `approved` مع الرمز الداخلي بعد موافقة فريق حرفة. |
| `confirmAccess` | `phone`, `code` من ست خانات، `deviceKey`, `purpose` | يُستدعى بعد الموافقة فقط. يفتح الجلسة ويحفظ الاسم والعنوان والبريد في سجل العضو. |
| `resumeAccess` | `phone`, `deviceKey` | يعيد جلسة جهاز سبق ربطه. |
| `ownerDeskCodes` | فارغ | قائمة طلبات الانضمام غير الموافق عليها: الاسم، الرقم، البريد، العنوان، النوع، الوقت. |
| `ownerApproveDesk` | `phone`, `purpose` | يوافق على الرقم، يمدد مهلة التأكيد 30 دقيقة، ويكتب في رسائل الإدارة: «تمت الموافقة على انضمامك لعائلة حرفة بنجاح». |

أخطاء ظاهرة: «اكتب بريداً إلكترونياً صحيحاً.»، «طلبك ما زال قيد التنفيذ.»، «انتهت مهلة الطلب. أعد الإرسال وانتظر الموافقة.»، «تعذرت الموافقة. أعد إرسال الطلب.»

### الحساب والحذف

الملف: `src/lib/account.ts`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `claimAccountSession` | `phone`, `deviceKey` | جلسة فقط إذا كان الجهاز مربوطاً مسبقاً. وإلا `account` أو `device` أو `rate`. |
| `requestDeleteCode` | `phone` | يرسل رمز حذف للحساب المسجّل دخوله وعلى نفس الرقم. حد للإرسال كل عشر دقائق. |
| `eraseAccount` | `phone`, `code` ست خانات، `deviceKey` | يحذف بيانات الرقم بعد التحقق. رقم فريق حرفة لا يُحذف. |
| `readDeleteCode` | `phone` | لا يعيد الرمز. الرد دائماً `{ code: "" }`. |

### العضو

`saveMember` في `src/lib/members.ts`. المدخل: `phone`, `name`, `role`, `tradeId`, `cityId`, `address`, `age` (16–90 أو فارغ), `fitness`, `photo` بصيغة `data:image/jpeg;base64` حتى 500 ألف حرف، `deviceKey`. يتطلب جلسة صاحب الرقم. دور فريق حرفة لا يُستبدل.

## الرادار والمطابقة

الملف: `src/lib/match-api.ts`. المسافة ثابتة 30 كم. عرض الكابتن 30 ثانية. البحث المعلّق أكثر من 10 دقائق ينتهي.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `setRadar` | `radarEnabled`, `smartAlertsEnabled`, `deviceKey` | يحفظ حالة الرادار والتنبيهات الذكية للكابتن. |
| `heartbeat` | `lat`, `lng`, `deviceKey` | نبضة موقع. بدونها لا يدخل الكابتن المرشحين. |
| `startSearch` | `orderId`, `deviceKey` | يبدأ البحث مرة واحدة لكل طلب. يُستدعى من إنشاء الطلب بعد مزامنة الطلب الحي. |
| `captainWatch` | `deviceKey` | عرض الرادار الحالي للكابتن، أو لا شيء. |
| `respondOffer` | `offerId`, `accept`, `deviceKey` | قبول أو رفض ذرّي: نفس الكابتن، والعرض لم تنتهِ مهلته. |
| `customerWatch` | `orderId`, `deviceKey` | حالة الزبون: بحث، عرض، العثور على كابتن، أو حديث. |
| `customerRespond` | `orderId`, `accept`, `deviceKey` | رد الزبون ذرّي على نفس النافذة غير المنتهية. |

القبول من لوحة الطلبات القديمة غير مستخدم. الكابتن يقبل من عرض الرادار فقط.

## الطلب الحي والمحادثة

الملف: `src/lib/live-jobs.ts` و`src/lib/job-chat.ts`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `pushLiveJob` | جسم الطلب الحي مع `deviceKey` و`touch` (`customer` أو `captain`) | ينشئ أو يحدّث الطلب. الكابتن يكتب برقم الكابتن، والزبون برقم الزبون. القبول يخصم حسب الرصيد ويرفض إن كان الجهاز غير موافق عليه أو الرصيد صفراً. |
| `pulseLive` | `id`, `touch`, `phone` أو `makerId`, الإحداثيات، `deviceKey` | يحدّث موقع الطرف فقط. حد 90 نبضة في الدقيقة. |
| `pullLiveJobs` | `phone` أو `captainPhone`, `tradeId`, `cityId`, `wide`, `since`, `deviceKey` | يسحب الطلبات الظاهرة لهذا الطرف. هاتف الزبون يُخفى عن كابتن غير مكلَّف. |
| `saveCaptainScore` | `phone`, `tradeId`, `deviceKey` | يعيد حساب تقييم الكابتن من الطلبات المقيَّمة. |
| `listJobMessages` | `jobId`, `deviceKey` | آخر 80 رسالة لأحد طرفي الطلب. |
| `pushJobMessage` | رسالة مُجهَّزة (`jobId`, المرسل، النوع، النص) و`deviceKey` | يضيف رسالة إن كان المرسل طرف الطلب. |

## الكابتن: الجهاز والمستمسكات

| الدالة | الملف | المدخل | ماذا تفعل |
|---|---|---|---|
| `deviceLinkStatus` | `device-bind.ts` | `phone`, `deviceKey` | `ok`, `pending`, `rejected`, `none`, `locked`. |
| `askDeviceLink` | `device-bind.ts` | `phone`, `deviceKey` | يطلب ربط جهاز جديد. |
| `useDeviceCode` | `device-bind.ts` | `phone`, `deviceKey`, `code` ست خانات | يستهلك رمز ربط لمرة واحدة. |
| `ownerDeviceLinks` | `device-bind.ts` | فارغ | طلبات الربط المعلقة. |
| `ownerDeviceDecide` | `device-bind.ts` | `id`, `approve` | موافقة أو رفض. المعرّف `أرقام-8 أحرف ست عشرية`. |
| `ownerDeviceCode` | `device-bind.ts` | فارغ | يصدر رمز ربط يعرض مرة واحدة. |
| `saveVehiclePaper` | `vehicle.ts` | `phone`, `deviceKey`, `portrait`, `pdf`, واختياري بيانات المركبة | يرفع الصورة والمستمسك ويلغي الموافقة السابقة حتى يوافق فريق حرفة من جديد. |
| `saveRevision` | `revision.ts` | `phone`, `kind` (`profile` أو `vehicle`), `summary`, `proof` صورة | يحفظ وثيقة تعديل الاسم أو العنوان أو الصورة أو المركبة. |

حقول المركبة عند وجودها: `kind`, `model`, `color`, `plate`, `chassis` من 6 إلى 20 حرفاً لاتينياً أو رقماً، `holder` (`owner` أو `driver`), `docName`, `docData`. لا يوجد حقل تأمين.

`openDossiers` قائمة الملفات بانتظار الموافقة أو الموافق عليها. `openDossier` يفتح ملفاً واحداً بالرقم. `approveCaptainFile` يوافق ويكتب: «تمت الموافقة على صورتك ومعلوماتك ومستمسكاتك من إدارة فريق حرفة».

## رسائل الإدارة والإشعارات

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `listNotices` | `phone`, `deviceKey` | آخر 20 رسالة إدارة لهذا الرقم: `id`, `title`, `body`, `at`. |
| `saveOrderNotice` | `phone`, `deviceKey`, `title`, `body` | يحفظ «لماذا لا يصل الطلب» بالمعرّف `why-` ثم الرقم. تُستبدل إن تكرر النص. |
| `sendNotice` | `phone` | فريق حرفة يرسل إشعاراً لهذا الرقم. |
| `vapidPublic` | لا مدخل، `GET` | المفتاح العام لإشعارات المتصفح. |
| `savePushSub` | `endpoint` يبدأ بـ `https://`, `p256dh`, `auth`, `phone`, `tradeId`, `cityId` | يحفظ اشتراك التنبيه. |
| `reportFault` | `message` (3 أحرف على الأقل)، `path` | يسجل عطلاً ظاهراً. حد 8 بلاغات متشابهة في الدقيقة. |

## المحفظة والدفع

الملف: `src/lib/wallet.ts` و`src/lib/zaincash.ts` و`src/lib/asiapay.ts`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `readWallet` | `phone`, `deviceKey` | رصيد الكابتن. أثناء التجربة المفتوحة الرصيد لا يُقفل. |
| `redeemVoucher` | `phone`, `code` بالشكل `HRF-XXXX-XXXX`, `deviceKey` | يشحن بطاقة مرة واحدة. |
| `holdCredit` | `id`, `phone`, `tradeId`, `quote`, `deviceKey` | يفحص الرصيد قبل الالتزام. |
| `settleCash` | `id`, `phone`, `amount`, `deviceKey` | يخصم عمولة الطلب النقدي. |
| `requestTopUp` | `phone`, `reference` من 6 إلى 40، `image` وصل، `deviceKey` | طلب شحن بانتظار التدقيق. رقم العملية لا يتكرر. |
| `listOwnReceipts` / `listReceipts` | `phone` أو جلسة فريق حرفة | وصولات الشحن. |
| `orderCard` | `phone`, `amount` من الفئات المعتمدة، `reference`, `image` | طلب شراء بطاقة. حد 3 طلبات معلقة. |
| `myCardOrders` | `phone` | طلبات بطاقات هذا الرقم. |
| `listCardOrders` | جلسة فريق حرفة | كل الطلبات. |
| `revealCard` | `id` | فريق حرفة يكشف رمزاً مرة واحدة بعد التأكيد. |
| `topUpZain` | — | مرفوض. الشحن يتم من البوابة لا بكتابة الرقم. |
| `loadInternalWallet` | — | مرفوض. لا تعبئة مجانية. |
| `issueInternalCard` | `phone`, `amount`, `deviceKey` | إصدار داخلي بعد دفع مثبت. |
| `mintVouchers` | `pin`, `amount`, `count` | فريق حرفة يصدر رموز بطاقات. الرموز تُعرض مرة واحدة. |
| `zaincashGate` / `walletTopupGate` | فارغ | هل البوابة مفتوحة. |
| `startZaincashPayment` | `orderId` اختياري | يبدأ دفع طلب. |
| `startWalletTopup` | `amount` إحدى `5000, 10000, 15000, 20000, 25000`, `deviceKey` | يبدأ شحن المحفظة. |
| `confirmZaincashPayment` | حسب تأكيد البوابة | يثبت العملية. |
| `listZaincashPayments` | فارغ | عمليات فريق حرفة. |
| `verifyZaincashPayment` | `id` | يعيد التحقق من عملية واحدة. |
| `asiaHawalaGate` | فارغ | هل حوالة آسيا مفتوحة. |
| `startAsiaTopup` | `amount` نفس فئات زين كاش، `deviceKey` | يبدأ الشحن. |
| `confirmAsiaTopup` | `orderId` يبدأ بـ `asia`, `deviceKey` | يثبت العملية. |

`cardGatewayGate` يفحص توفر بوابة البطاقة ولا ينفّذ دفعاً وحده.

## لوحة فريق حرفة

الملف: `src/lib/control.ts`. الجلسة بعد `ownerLogin`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `ownerLogin` | `pin` | يفتح جلسة فريق حرفة أو يرفض. |
| `ownerLogout` | فارغ | يغلق الجلسة. |
| `ownerBrief` | فارغ | ملخص الأعضاء، الطلبات، الأعطال، والحظر. |
| `appPower` | فارغ | هل التطبيق مفتوح. |
| `setAppPower` | `open`, `password` | يفتح التطبيق أو يغلقه. |
| `getRelease` | `GET` بدون مدخل | رقم الإصدار. |
| `getControl` | فارغ | `feeRate` و`trialOpen`. العمولة المعادة 10. |
| `setOwnedFee` | `feeRate` | مسار العمولة. القيمة المطبَّقة تبقى 10. |
| `setTrial` | `open` | فتح التجربة أو إغلاقها. الفتح مرفوض إذا أُلغيت التجربة. |
| `releaseJobFee` | `id` | يحرر عمولة طلب في مرحلة العمولة بعد رقم عملية. |
| `ownerSource` | `password`, `path` اختياري | قراءة مصدر محدد لفريق حرفة. المسار بلا `..`. |
| `banUser` | `phone`, `reason` إحدى `abuse`, `fraud`, `fake`, `noshow`, `danger` | حظر. |
| `liftBan` | `phone` | رفع الحظر. |
| `trashMember` | `phone`, `days` إحدى `7`, `30`, `60` | أرشفة ثم حذف مؤجل. |
| `memberFile` | `phone` | ملف العضو: الاسم، العنوان، الحرفة، الصورة. |
| `getBrandMarks` | `GET` | ختما الزبون والكابتن. |
| `setBrandMark` | `kind`, `image` بصيغة jpeg وbase64 حتى 500 ألف حرف | يستبدل الختم. |

## المراجعة

الملف: `src/lib/review-access.ts`.

| الدالة | المدخل | ماذا تفعل |
|---|---|---|
| `reviewReady` | `GET` | هل باب المراجعة مفتوح. |
| `unlockReview` | كلمة المراجعة | يفتح الباب إن طابقت. |
| `openReview` | بيانات المراجعة | يفتح السجل بعد الفتح. |

## ما لا تغيّره هذه الوثيقة

الوثيقة تصف السلوك الحالي. تغيير مسافة الرادار، أو إعادة حقل الرمز في التسجيل، أو إعادة مسار القبول القديم، يحتاج تعديلاً في الكود ثم تحديث هذا الملف.
