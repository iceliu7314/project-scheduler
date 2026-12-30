// 匯出 MS Project 的 XML（MSPDI）：用 Project 直接開啟，再另存成 .mpp。
// .mpp 是微軟未公開的格式，網頁無法產生；XML 是 Project 自己的交換格式，排程資料完整。
const esc = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
const el = (k, v) => v == null ? '' : `<${k}>${v}</${k}>`;
const all = o => Object.entries(o).map(([k, v]) => el(k, v)).join('');
const TEXT = i => 188743680 + (i < 5 ? 51 + i * 3 : i < 10 ? 61 + i : 307 + i); // 自訂欄位「文字1」到「文字30」的代號
const TYPE = { FF: 0, FS: 1, SF: 2, SS: 3 };
const HOURS = [['08:00:00', '12:00:00'], ['13:00:00', '17:00:00']], WORK = el('WorkingTimes', HOURS.map(([a, b]) => el('WorkingTime', all({ FromTime: a, ToTime: b }))).join(''));

/* S：Sched；sch：排好的結果；F：專案；cols：自訂欄位 [{ n, get(列) }] */
export function toProject(S, sch, F, cols = []) {
  const { rows, by, cal } = sch, p0 = S.toN(F.start) ?? S.today(), leaf = rows.filter(r => !r.sum), use = cols.slice(0, 30);
  const day = n => S.toS(Math.floor(n)), at = n => `${day(n)}T${n % 1 ? '13:00:00' : '08:00:00'}`, till = n => n % 1 ? `${day(n)}T12:00:00` : `${day(n - 1)}T17:00:00`, len = d => { const q = Math.round(d * 480); return `PT${Math.floor(q / 60)}H${q % 60}M0S`; };
  const s0 = Math.min(p0, ...leaf.map(r => Math.floor(r.S))), e1 = Math.max(p0 + 1, ...leaf.map(r => r.E)), wk = F.skip !== false;
  const base = n => !wk || (S.dow(n) > 0 && S.dow(n) < 6), lo = s0 - 366, hi = Math.ceil(e1) + 1096;
  const exc = [...cal.runs(lo, hi, n => base(n) && !cal.work(n)).map(q => [...q, 0]), ...cal.runs(lo, hi, n => !base(n) && cal.work(n)).map(q => [...q, 1])].sort((a, b) => a[0] - b[0]);
  // 名稱一定要是「標準」：Project 匯入時先用同名的行事曆換算進度，換別的名字，假日與補班附近的工期會算錯
  const calendar = el('UID', 1) + el('Name', '標準') + all({ IsBaseCalendar: 1, IsBaselineCalendar: 0, BaseCalendarUID: -1 })
    + el('WeekDays', [1, 2, 3, 4, 5, 6, 7].map(d => { const on = !wk || (d > 1 && d < 7); return el('WeekDay', all({ DayType: d, DayWorking: +on }) + (on ? WORK : '')); }).join(''))
    + (exc.length ? el('Exceptions', exc.map(([a, b, w]) => el('Exception', el('EnteredByOccurrences', 0) + el('TimePeriod', all({ FromDate: day(a) + 'T00:00:00', ToDate: day(b - 1) + 'T23:59:00' })) + all({ Occurrences: b - a, Name: esc(w ? '補班日' : cal.name(a) || '休假日'), Type: 1, DayWorking: w }) + (w ? WORK : ''))).join('')) : '');
  const links = r => sch.cyc ? [] : (r.t.preds || []).filter(l => by.has(l.id));
  const odd = (r, l) => r.sum && (l.type || 'FS')[1] === 'F'; // Project 的摘要任務只接受 FS、SS
  const task = r => {
    const t = r.t, zero = r.ms, a = zero && r.eod ? till(r.S) : at(r.S), z = zero ? a : till(r.E), held = !r.sum && !!t.at, d = held ? cal.count(r.S, r.E) : r.dur, pct = r.pct || 0;
    let has = false, loose = sch.cyc;
    for (let q = r; q; q = by.get(q.par)) for (const l of links(q)) { has = true; loose ||= odd(q, l); }
    // 開始日的限制：固定的開始日是「不得早於」；其他情況只在 Project 會排得更早時才加
    const from = r.sum || held ? null : loose ? r.S : t.start ? cal.next(S.toN(t.start) + (t.pm ? .5 : 0)) : s0 < p0 || (has && !r.drv?.length) ? p0 : null;
    return el('Task', all({ UID: r.n, ID: r.n, Name: esc(t.name || '未命名'), Active: 1, Manual: +held, Type: 1, IsNull: 0, WBS: r.wbs, OutlineNumber: r.wbs, OutlineLevel: r.lv + 1, Priority: 500, Start: a, Finish: z, Duration: len(d), ...(held ? { ManualStart: a, ManualFinish: z, ManualDuration: len(d) } : {}), DurationFormat: 7, EffortDriven: 0, Estimated: 0, Milestone: +(!r.sum && !!r.mk), Summary: +r.sum, PercentComplete: pct,
      ...(r.sum ? {} : { ...(pct ? { ActualStart: a, ...(pct === 100 ? { ActualFinish: z } : {}) } : {}), ActualDuration: len(d * pct / 100), RemainingDuration: len(d - Math.round(d * pct * 4.8) / 480) }), // 少了剩餘工期，Project 會把工期當成 0
      ConstraintType: from == null ? 0 : 4, CalendarUID: -1, ConstraintDate: from == null ? null : at(from) })
      + links(r).filter(l => !odd(r, l)).map(l => el('PredecessorLink', all({ PredecessorUID: by.get(l.id).n, Type: TYPE[l.type || 'FS'], CrossProject: 0, LinkLag: Math.round((l.lag || 0) * 4800), LagFormat: 7 }))).join('')
      + use.map((c, i) => { const v = c.get(r); return v == null || v === '' ? '' : el('ExtendedAttribute', all({ FieldID: TEXT(i), Value: esc(String(v).slice(0, 255)) })); }).join(''));
  };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Project xmlns="http://schemas.microsoft.com/project">'
    + all({ SaveVersion: 14, Title: esc(F.name), ScheduleFromStart: 1, StartDate: day(s0) + 'T08:00:00', FinishDate: till(e1), CalendarUID: 1, DefaultStartTime: '08:00:00', DefaultFinishTime: '17:00:00', MinutesPerDay: 480, MinutesPerWeek: wk ? 2400 : 3360, DaysPerMonth: wk ? 20 : 30, DefaultTaskType: 1, DurationFormat: 7, HonorConstraints: 1, NewTasksEffortDriven: 0, NewTasksEstimated: 0, NewTasksAreManual: 0 })
    + (use.length ? el('ExtendedAttributes', use.map((c, i) => el('ExtendedAttribute', all({ FieldID: TEXT(i), FieldName: 'Text' + (i + 1), Alias: esc(c.n.slice(0, 50)) }))).join('')) : '')
    + el('Calendars', el('Calendar', calendar)) + el('Tasks', rows.map(task).join('')) + '</Project>\n';
}
