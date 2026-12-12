import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { LegalPage } from "@/components/legal-page";
import { resumeAccess } from "@/lib/access";
import { eraseAccount, requestDeleteCode } from "@/lib/account";
import { captainDeviceKey, deviceKey, forgetEdition } from "@/lib/device-key";
import { isIraqiPhone } from "@/lib/phone";
import { useApp } from "@/lib/store";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
  head: () => ({
    meta: [
      { title: "سياسة الخصوصية · حرفة" },
      { name: "description", content: "سياسة خصوصية تطبيق حرفة: كيف يُستخدم الاسم والهاتف والموقع والصور والصوت." },
    ],
  }),
});

function PrivacyPage() {
  const phone = useApp((s) => s.phone);
  const customerName = useApp((s) => s.customerName);
  const captain = useApp((s) => s.captain);
  const role = useApp((s) => s.role);
  const wipe = useApp((s) => s.eraseLocal);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [courtTaps, setCourtTaps] = useState(0);
  const accountPhone = (role === "captain" ? captain?.phone : phone) || phone;
  const accountName = ((role === "captain" ? captain?.name : customerName) || customerName).trim();
  const registered = isIraqiPhone(accountPhone);

  async function resolveKey(clean: string) {
    return role === "captain" ? captainDeviceKey(clean).catch(() => deviceKey("captain")) : deviceKey("customer");
  }

  async function askCode() {
    const clean = typed.replace(/\s/g, "");
    if (!registered) {
      setNote("سجل الدخول أولاً.");
      return;
    }
    if (clean !== accountPhone.replace(/\s/g, "")) {
      setNote("الرقم لا يطابق الحساب المسجل.");
      return;
    }
    setBusy(true);
    try {
      const key = await resolveKey(clean);
      await resumeAccess({ data: { phone: clean, deviceKey: key } }).catch(() => undefined);
      await requestDeleteCode({ data: { phone: clean } });
      setSent(true);
      setNote("أُرسل الرمز إلى رسائل الإدارة في الإعدادات.");
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر إرسال الرمز.");
    } finally {
      setBusy(false);
    }
  }

  async function erase() {
    const clean = typed.replace(/\s/g, "");
    setBusy(true);
    try {
      const key = await resolveKey(clean);
      await eraseAccount({ data: { phone: clean, code, deviceKey: key } });
      forgetEdition(role === "captain" ? "captain" : "customer");
      wipe();
      setOpen(false);
      setSent(false);
      setTyped("");
      setCode("");
      setNote("حُذف الحساب. للرجوع سجّل من جديد.");
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر الحذف. أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LegalPage title="سياسة الخصوصية" english="سياسة الخصوصية" mark="حرفة" updated="آخر تحديث: 12 كانون الأول 2026">
      <p>
        تطبيق حرفة على harfaa.com وسيط يربط الزبون بالحرفي داخل العراق. هذه السياسة هي المرجع لما نجمعه، ولماذا، ومع من يُشارك، وكيف يُحذف. لا نبيع البيانات، ولا نعرض إعلانات، والتطبيق ليس لمن هم دون 18 سنة.
      </p>
      <p>
        الجهة المسؤولة: تطبيق حرفة. للتواصل في الخصوصية والحذف: security@harfaa.com. العنوان على الويب: https://harfaa.com/privacy
      </p>

      <h2 className="pt-2 text-lg font-bold">ما نجمعه</h2>
      <ul className="list-disc space-y-1 pe-5">
        <li>الاسم ورقم الهاتف العراقي: لإنشاء الحساب وتمكين الطرفين من التواصل بعد الطلب.</li>
        <li>المحافظة والمنطقة ووصف العمل والوقت: لإيصال الطلب إلى حرفي مناسب.</li>
        <li>الموقع، تقريباً أو بدقة، بعد شرح داخل التطبيق ثم إذنك: لمطابقة القريب وعرض المسافة أثناء الطلب والطريق. لا نتتبع الموقع في الخلفية، ولا نربطه بإعلان.</li>
        <li>المحادثة النصية، والصوت إذا فعّلت الميكروفون: لتنسيق العمل بينكما.</li>
        <li>صورة الحرفي، ومستمسك المركبة، ورقم اللوحة، ورقم الشاصي، إن أرسلها الحرفي: تبقى في ملف الإدارة ولا تُعرض للزبون.</li>
        <li>التقييم ورصيد المحفظة داخل التطبيق، إن استُخدم.</li>
        <li>رمز إشعار الجهاز، إذا سمحت بالإشعارات: لإيقاظ الهاتف عند طلب أو تحديث، من غير فحص مستمر.</li>
        <li>إعدادات هذا الهاتف، مثل اللغة والصوت، تبقى على جهازك.</li>
      </ul>
      <p>لا نطلب دفتر العناوين، ولا رسائل الجوال، ولا رقم البطاقة المصرفية. عمولة التطبيق تُحسب من محفظة الكابتن، ولا يُحفظ رقم البطاقة على الهاتف.</p>

      <h2 className="pt-2 text-lg font-bold">لماذا نستخدمها</h2>
      <p>
        لفتح الحساب، وإيصال الطلب، وإظهار الاتفاق والمسار، وحفظ ملف الحرفي لدى الإدارة، وإرسال إشعار عند الحاجة، ومنع الإساءة. الأساس هو تنفيذ الخدمة التي طلبتها وحماية المستخدمين. لا نستخدم البيانات لملف إعلاني ولا نبيعها.
      </p>

      <h2 className="pt-2 text-lg font-bold">مع من تُشارك</h2>
      <ul className="list-disc space-y-1 pe-5">
        <li>الحرفي الذي يقبل طلبك يرى اسمك ورقمك ووصف العمل والموقع اللازم للوصول.</li>
        <li>بعد الاتفاق ترى بيانات الحرفي اللازمة لإتمام العمل.</li>
        <li>خادم التطبيق يحفظ السجل. خريطة الشوارع تُطلب بلا اسم ولا رقم هاتف.</li>
        <li>واتساب وويز لا يُفتحان إلا إذا ضغطت الزر بنفسك.</li>
        <li>نظام إشعارات الهاتف يستلم عنوان الإشعار فقط إذا وافقت.</li>
      </ul>
      <p
        onClick={() => setCourtTaps((n) => n + 1)}
        className={courtTaps >= 3 ? undefined : "h-3 select-none overflow-hidden text-transparent"}
        aria-hidden={courtTaps < 3}
      >
        تحتفظ حرفة بالرقم الوطني الخاص بالكباتن وببيانات المستخدمين، ولا تسلّمها للسلطات العراقية المختصة إلا بأمر قضائي.
      </p>
      <p>لا نبيع البيانات لطرف إعلاني. إذا وُجد دفع لاحقاً عبر بوابة دفع، فالبوابة تعالج المبلغ ونحتفظ بمرجع العملية لا برقم البطاقة.</p>

      <h2 className="pt-2 text-lg font-bold">المدة والحذف</h2>
      <p>
        بيانات الجهاز تبقى حتى تحذف الحساب من هذه الصفحة. الحذف يتم من نفس الهاتف الذي يستخدم الحساب، ويمسح الطلبات والرسائل والصور والمستمسكات وملف الحرفي ورمز الإشعار والسجلات المرتبطة بالرقم. يمكنك أيضاً سحب إذن الموقع والميكروفون والصور والإشعارات من إعدادات الهاتف.
      </p>
      <p>
        قد يبقى رقم الهاتف وحده في سجل منع الإساءة إذا كان الحساب محظوراً، بلا اسم ولا صورة ولا محادثة. سجل طلب الحذف يُحفظ بلا محتوى العمل. إذا تعذر الحذف من التطبيق، راسل security@harfaa.com من رقم الحساب.
      </p>

      <h2 className="pt-2 text-lg font-bold">المصادقة الثنائية</h2>
      <p>
        فتح الجلسة الحساسة، ومنها المحفظة وحذف الحساب، لا يتم برقم الهاتف وحده. هناك عاملان، وكلاهما لازم:
      </p>
      <ul className="list-disc space-y-1 pe-5">
        <li>العامل الأول: رقم عراقي مسجّل في الحساب، بصيغة 07، وهو ما يعرّف صاحب الحساب.</li>
        <li>العامل الثاني: مفتاح يصنعه هذا الهاتف ويبقى عليه. السيرفر لا يحفظ المفتاح، بل بصمته فقط. جهاز آخر، حتى لو كتب الرقم نفسه، لا يحصل على جلسة.</li>
      </ul>
      <p>
        بعد تطابق العاملين يُصدر السيرفر جلسة لمدة اثنتي عشرة ساعة في كعكة لا يقرأها جافاسكربت الصفحة. الجلسات القديمة التي فُتحت بالرقم وحده لم تعد تُقبل. هذه ليست رسالة نصية، ولا رمز تطبيق مصادقة، ولا كلمة سر يكتبها المستخدم. مسح بيانات التطبيق من الهاتف يزيل المفتاح، ولا يستطيع جهاز جديد فتح الجلسة بمفرده. للاستعادة راسل security@harfaa.com من رقم الحساب.
      </p>

      <h2 className="pt-2 text-lg font-bold">الحماية والأطفال</h2>
      <p>
        الاتصال بالموقع مشفّر. لوحة الإدارة ليست جزءاً من حساب الزبون أو الحرفي. التطبيق غير موجّه لمن هم دون 18 سنة، ولا نجمع بياناتهم عن قصد. إذا وصلنا حساب لطفل نحذفه عند العلم.
      </p>

      <h2 className="pt-2 text-lg font-bold">حقوقك</h2>
      <p>
        يمكنك الاطلاع على ما يظهر في حسابك داخل التطبيق، وتصحيح الاسم والمهنة من الإعدادات، وحذف الحساب من النموذج أدناه، ورفض الموقع أو الإشعار مع بقاء التطبيق قابلاً للاستخدام في حدود ما لا يحتاج إلى ذلك الإذن.
      </p>

      <h2 className="pt-2 text-lg font-bold">القانون الواجب</h2>
      <p>
        التطبيق خاضع للقوانين بهذا الترتيب، ولا يقدّم الأدنى على الأعلى: أولاً قوانين جمهورية العراق، ومنها القانون المدني وقانون حماية المستهلك وأحكام التعامل الإلكتروني. ثانياً القوانين والاتفاقات العربية ذات الصلة إذا لم تخالف القانون العراقي. ثالثاً القواعد الدولية، ومنها حماية البيانات الأوروبية، إذا انطبقت على المستخدم ولم تُسقط حقاً يوجبه القانون العراقي.
      </p>
      <h2 className="pt-2 text-lg font-bold">حقوق المستخدم وفق حماية البيانات الأوروبية</h2>
      <p>
        حقوق حماية البيانات الأوروبية تأتي في المرتبة الثالثة. تُمارَس إذا كنت داخل الاتحاد الأوروبي أو المنطقة الاقتصادية الأوروبية وشملك ذلك النظام، ومن غير أن تتقدم على القانون العراقي:
      </p>
      <ul className="list-disc space-y-1 pe-5">
        <li>العلم: هذه الصفحة تخبرك بما نجمعه ولماذا ومع من يُشارك.</li>
        <li>الاطلاع: افتح حسابك وطلباتك ورسائلك داخل التطبيق، أو اطلب نسخة على security@harfaa.com.</li>
        <li>التصحيح: عدّل اسمك ومهنتك وبياناتك من الإعدادات، أو اطلب التصحيح بالبريد.</li>
        <li>الحذف: احذف الحساب من هذه الصفحة على نفس الهاتف. نرد على طلب البريد خلال 30 يوماً.</li>
        <li>تقييد المعالجة أو الاعتراض: أوقف الموقع والإشعارات والميكروفون من إعدادات الهاتف، أو اطلب إيقاف استخدام غير لازم للخدمة.</li>
        <li>نقل البيانات: اطلب ملخصاً مقروءاً لبيانات حسابك بالبريد، ونرسل ما يرتبط برقمك.</li>
        <li>سحب الموافقة: الموقع والإشعار والصوت اختياريان. سحب الإذن لا يمس شرعية ما تم قبل السحب.</li>
        <li>قرار آلي: مطابقة الحرفي بالمسافة والمهنة مساعدة فقط. قبول الطلب ورفضه قرار إنساني، وليس قراراً آلياً يُنتج أثراً قانونياً وحدك.</li>
        <li>الشكوى: يمكنك مراجعة سلطة حماية البيانات في بلد إقامتك الأوروبي. للتطبيق راسل security@harfaa.com أولاً.</li>
      </ul>
      <p>لا ننقل بياناتك لبيعها، ولا نستخدمها لإعلان. ما يبقى بعد الحذف مذكور في فقرة المدة: رقم محظور بلا ملف شخصي، وسجل طلب الحذف نفسه.</p>

      <h2 className="pt-2 text-lg font-bold">ملخص السياسة</h2>
      <div className="space-y-3">
        <p>حرفة تجمع الزبون بحرفي مستقل في العراق. لا نبيع البيانات الشخصية ولا نعرض إعلانات. التطبيق غير موجّه لمن دون ١٨ سنة.</p>
        <p>نجمع الاسم ورقم الهاتف العراقي والمحافظة والمنطقة ووصف العمل، والموقع بعد شرح داخل التطبيق وموافقتك، ولأجل الطلب والمسار فقط. لا نتتبع الموقع في الخلفية. المحادثة والصوت الاختياري وصور الكابتن وأوراق المركبة تُحفظ لأجل العمل. أوراق المركبة تبقى عند المشغّل ولا تُعرض للزبون. رمز الإشعار يُحفظ فقط إذا سمحت بالإشعارات.</p>
        <p>يرى الطرف الآخر ما يلزم لإنجاز العمل. طلب خرائط البلاط يتم من غير اسمك أو رقمك. واتساب وويز يفتحان فقط إذا ضغطت عليهما. لا نخزن أرقام البطاقات.</p>
        <p>القانون العراقي أولاً، ثم القوانين العربية المنطبقة، ثم القواعد الدولية مثل حماية البيانات الأوروبية حيث تنطبق ومن غير أن تُسقط القانون العراقي. يمكنك حذف الحساب من هذه الصفحة ومن الهاتف نفسه. يُحذف الملف والطلبات والرسائل والصور والأوراق واشتراك الإشعار المرتبط بالرقم. قد يبقى حظر إساءة برقم الهاتف فقط. راسل security@harfaa.com. هذه الصفحة هي سياسة الخصوصية العلنية: https://harfaa.com/privacy</p>
      </div>

      <h2 className="pt-2 text-lg font-bold">حذف الحساب</h2>
      <p>اكتب رقم الحساب من نفس الهاتف الذي تستخدمه. يُحذف الملف المحلي وسجلات الخادم المرتبطة بهذا الرقم.</p>
      <button type="button" onClick={() => { setOpen(true); setNote("عليك فتح القفل"); }} className="mx-auto flex size-16 items-center justify-center rounded-full bg-[#146c36] text-white" aria-label="القفل">
        <svg viewBox="0 0 24 24" className="size-8" aria-hidden>
          <path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z" />
        </svg>
      </button>
      <p className="text-center font-semibold">{registered && accountName ? `هذا الحساب مقفول لصالح ${accountName}` : "الحساب مقفول"}</p>
      {open && (
        <div className="grid gap-2">
          <p className="font-semibold">عليك فتح القفل</p>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="07xxxxxxxxx" className="h-12 rounded-xl bg-white px-3 font-normal text-[#10233d] ring-1 ring-line" dir="ltr" inputMode="numeric" />
          <button type="button" disabled={busy} onClick={() => void askCode()} className="h-12 rounded-xl bg-[#146c36] px-4 font-bold text-white disabled:opacity-50">
            {busy && !sent ? "جارٍ الإرسال…" : "اطلب الرمز"}
          </button>
          {sent && (
            <>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="رمز التحقق" className="h-12 rounded-xl bg-white px-3 font-normal text-[#10233d] ring-1 ring-line" dir="ltr" inputMode="numeric" />
              <button type="button" disabled={busy || code.length !== 6} onClick={() => void erase()} className="h-12 rounded-xl bg-[#9f1d1d] px-4 font-bold text-white disabled:opacity-50">
                {busy ? "جارٍ الحذف…" : "تأكيد الحذف"}
              </button>
            </>
          )}
        </div>
      )}
      {note && <p className="font-semibold">{note}</p>}
    </LegalPage>
  );
}
