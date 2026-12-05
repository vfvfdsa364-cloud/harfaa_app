type ClockRow = {
  stage?: string;
  workAt?: number | null;
  entry?: boolean;
};

/** الوصول لا يفتح ساعة العمل. طلب بدأ العمل يبقى كما هو. */
export function arrivalKeepsClock(row: ClockRow) {
  return Boolean(row.workAt) || row.stage === "work";
}

export function arrivedPatch<T extends ClockRow>(row: T): T {
  if (arrivalKeepsClock(row)) return row;
  return { ...row, stage: "arrived" };
}

/** ساعة الأجرة تُفتح فقط من تأكيد بدء العمل، وتُحفظ إن كانت موجودة. */
export function workStartPatch<T extends ClockRow>(row: T, syncedAt: number): T {
  return {
    ...row,
    stage: "work",
    entry: true,
    workAt: row.workAt && row.workAt > 0 ? row.workAt : syncedAt,
  };
}
