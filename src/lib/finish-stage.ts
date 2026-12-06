/** الاتفاق القائم يمكن إنهاؤه. البحث والعرض الجديد لا يُغلقان من هنا. */
export function canFinishStage(stage?: string | null) {
  return stage === "go" || stage === "arrived" || stage === "pay" || stage === "fee" || stage === "work";
}
