import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";

export const Route = createFileRoute("/refund")({
  component: RefundPage,
  head: () => ({
    meta: [
      { title: "سياسة رد الأموال · حرفة" },
      { name: "description", content: "Refund policy for Harfaa credit, vouchers, and completed work." },
    ],
  }),
});

function RefundPage() {
  return (
    <LegalPage title="سياسة رد الأموال" english="Refund Policy" updated="آخر تحديث: 12 تشرين الثاني 2026 · Last updated: 12 November 2026">
      <p>
        هذه السياسة توضّح متى يُرد المال ومتى لا يُرد. حرفة وسيلة وصل، وليست البائع لعمل الحرفي. أجرة العمل يتفق عليها الزبون والكابتن مباشرة.
      </p>
      <p>
        Harfaa is a matching service. The craft price is agreed between the customer and the captain. This policy covers Harfaa credit and printed or electronic top-up codes only.
      </p>
      <h2 className="pt-2 text-lg font-bold">ما الذي يُرد</h2>
      <ul className="list-disc space-y-1 pe-5">
        <li>رمز بطاقة لم يُستخدم ولم يُشحن: يُلغى خلال ١٤ يوماً من إصداره، ويُرد ثمنه بنفس وسيلة الدفع إن كانت معروفة.</li>
        <li>رصيد شُحن بالخطأ أو مرتين: يُعاد المبلغ الزائد إلى رصيد حرفة خلال ١٤ يوماً من طلب المراجعة.</li>
        <li>خصم عمولة عن طلب لم يبدأ العمل فيه بسبب عطل في التطبيق: يُعاد الخصم إلى رصيد الكابتن.</li>
        <li>استخدام غير مصرح به من الحساب، بعد التحقق: يُعاد الرصيد الذي ثبت سحبه دون إذن، إن بقي ممكناً استرداده.</li>
      </ul>
      <h2 className="pt-2 text-lg font-bold">ما الذي لا يُرد</h2>
      <ul className="list-disc space-y-1 pe-5">
        <li>الرصيد الذي خُصم بعد بدء العمل، إذا بدأ الكابتن التنفيذ حسب الاتفاق.</li>
        <li>رمز استُخدم مرة واحدة. الرمز لا يُعاد ولا يُنقل.</li>
        <li>رصيد الترحيب المجاني البالغ ٥٠٬٠٠٠ دينار. هو منحة، لا ثمناً مدفوعاً.</li>
        <li>أجرة الزبون للكابتن. طلب استرجاعها يكون بين الطرفين، خارج رصيد التطبيق.</li>
        <li>خلاف على جودة العمل بعد إتمامه. يُعالج بالتقييم والإبلاغ، لا برد عمولة بدأت مقابل الوصل.</li>
      </ul>
      <h2 className="pt-2 text-lg font-bold">المدة وطريقة الرد</h2>
      <p>
        يُقدَّم الطلب خلال ١٤ يوماً من العملية، ويُبت فيه خلال ١٤ يوماً من اكتمال البيانات. الرد يكون إلى رصيد حرفة، أو إلغاء رمز لم يُستخدم. لا يُحول نقداً إلا إذا وصل ثمن البطاقة إلى حساب التطبيق وثبت أن الرمز لم يُشحن. رسوم المصرف التي يخصمها المصرف لا تستردها حرفة.
      </p>
      <p>
        A request must be made within 14 days. Unused codes and duplicate or failed charges are refunded. Credit already used to start a job, and the free welcome balance, are not refundable. The decision is issued within 14 days after the request is complete.
      </p>
      <h2 className="pt-2 text-lg font-bold">الاحتيال</h2>
      <p>
        الرمز المزوّر أو المعاد استخدامه باطل. لحرفة إيقاف الرصيد وحظر الحساب إذا ظهر تلاعب. هذه السياسة لا تحد من أي حق إلزامي يمنحه قانون جمهورية العراق للمستهلك. عند التعارض يُقدَّم القانون العراقي، ثم القانون العربي ذو الصلة، ثم القاعدة الدولية.
      </p>
    </LegalPage>
  );
}
