// exam-dates.js — 會考／學測預設日期推算
// 規則：
// - 國中教育會考：5 月第三個星期六、日
// - 大學學測：1 月第三個星期五、六、日；若離農曆春節太近（3 天內）則往前一週
// 注意：這是依規律的「預估」，實際日期以大考中心公告為準。

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ExamDates = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // 農曆春節（正月初一）日期，用於避免學測撞到春節
  const LUNAR_NEW_YEAR = {
    2023: '2023-01-22',
    2024: '2024-02-10',
    2025: '2025-01-29',
    2026: '2026-02-17',
    2027: '2027-02-06',
    2028: '2028-01-26',
    2029: '2029-02-13',
    2030: '2030-02-03',
    2031: '2031-01-23',
    2032: '2032-02-11',
    2033: '2033-01-31',
    2034: '2034-02-19',
    2035: '2035-02-08',
  };

  function localDateStr(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /// 學年度起始年：9 月以後算當年，1～8 月算前一年。
  function schoolYearStart(date = new Date()) {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    return m >= 9 ? y : y - 1;
  }

  function gradeNumber(grade) {
    return { 國一: 7, 國二: 8, 國三: 9, 高一: 10, 高二: 11, 高三: 12 }[grade] || null;
  }

  /// 5 月第三個星期六、日
  function thirdWeekendOfMay(year) {
    const may1 = new Date(year, 4, 1);
    const firstSat = 1 + ((6 - may1.getDay() + 7) % 7);
    const sat = firstSat + 14;
    return [
      localDateStr(new Date(year, 4, sat)),
      localDateStr(new Date(year, 4, sat + 1)),
    ];
  }

  /// 1 月第三個星期五、六、日
  function thirdFridayWeekend(year) {
    const jan1 = new Date(year, 0, 1);
    const firstFri = 1 + ((5 - jan1.getDay() + 7) % 7);
    const fri = firstFri + 14;
    return [0, 1, 2].map(off => localDateStr(new Date(year, 0, fri + off)));
  }

  /// 1 月第二個星期五、六、日
  function secondFridayWeekend(year) {
    const jan1 = new Date(year, 0, 1);
    const firstFri = 1 + ((5 - jan1.getDay() + 7) % 7);
    const fri = firstFri + 7;
    return [0, 1, 2].map(off => localDateStr(new Date(year, 0, fri + off)));
  }

  function daysBetween(a, b) {
    const toDate = (s) => new Date(s + 'T00:00:00');
    return Math.round((toDate(b) - toDate(a)) / 86400000);
  }

  function gsatDates(year) {
    const third = thirdFridayWeekend(year);
    const lny = LUNAR_NEW_YEAR[year];
    // 第三個週日離春節太近（3 天內）就往前一週，避開農曆春節
    if (lny && daysBetween(third[2], lny) <= 3) {
      return secondFridayWeekend(year);
    }
    return third;
  }

  /// 依學年度差自動升年級。
  function advanceGrade(grade, storedSchoolYear, currentSchoolYear) {
    const order = ['國一', '國二', '國三', '高一', '高二', '高三'];
    const idx = order.indexOf(grade);
    if (idx < 0 || !storedSchoolYear) {
      return { grade, advanced: false, steps: 0, kindChanged: false };
    }
    const steps = currentSchoolYear - storedSchoolYear;
    if (steps <= 0) {
      return { grade, advanced: false, steps: 0, kindChanged: false };
    }
    const newIdx = Math.min(order.length - 1, idx + steps);
    const oldKind = idx <= 2 ? 'cap' : 'gsat';
    const newKind = newIdx <= 2 ? 'cap' : 'gsat';
    return {
      grade: order[newIdx],
      advanced: newIdx !== idx,
      steps,
      kindChanged: oldKind !== newKind,
    };
  }

  /// 依年級推算下一個會考／學測；國中→會考，高中→學測。
  /// now 可傳入固定日期以便測試。
  function defaultBigExam(grade, now = new Date()) {
    const g = gradeNumber(grade);
    if (!g) return null;
    const sy = schoolYearStart(now);
    if (g <= 9) {
      const gradYear = sy + (9 - g) + 1;
      return {
        kind: 'cap',
        label: '國中教育會考',
        name: `${gradYear - 1911} 會考`,
        dates: thirdWeekendOfMay(gradYear),
      };
    }
    const gradYear = sy + (12 - g) + 1;
    return {
      kind: 'gsat',
      label: '大學學測',
      name: `${gradYear - 1911} 學測`,
      dates: gsatDates(gradYear),
    };
  }

  return {
    LUNAR_NEW_YEAR,
    schoolYearStart,
    gradeNumber,
    thirdWeekendOfMay,
    thirdFridayWeekend,
    secondFridayWeekend,
    daysBetween,
    gsatDates,
    advanceGrade,
    defaultBigExam,
  };
});
