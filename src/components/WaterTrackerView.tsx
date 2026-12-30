import {
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Droplets,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

const SETTINGS_KEY = 'lifemate_water_settings_v1';
const DAILY_KEY = 'lifemate_water_daily_v1';
const NOTIFIED_KEY = 'lifemate_water_notified_v1';

interface WaterSlot {
  id: string;
  time: string; // HH:MM
  targetMl: number;
}

interface WaterSettings {
  dailyGoalMl: number;
  wakeTime: string;
  sleepTime: string;
  slots: WaterSlot[];
}

interface WaterLog {
  id: string;
  amountMl: number;
  timeLabel: string; // HH:MM
}

interface DailyWaterRecord {
  dateKey: string; // Local YYYY-MM-DD
  logs: WaterLog[];
  completedSlotIds: string[];
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDateFromKey(dateKey: string): string {
  return dateKey.replaceAll('-', '/');
}

function formatNowTime(date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes()
  ).padStart(2, '0')}`;
}

function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function getSlotAnchorMinutes(slotTime: string, wakeTime: string, sleepTime: string): number {
  const wakeMin = parseTimeToMinutes(wakeTime);
  const sleepMin = parseTimeToMinutes(sleepTime);
  const slotMin = parseTimeToMinutes(slotTime);
  if (sleepMin <= wakeMin && slotMin < wakeMin) {
    return slotMin + 1440;
  }
  return slotMin;
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const mod = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(mod / 60)).padStart(2, '0');
  const m = String(mod % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function clampGoal(ml: number): number {
  if (!Number.isFinite(ml)) {
    return 2000;
  }
  return Math.min(6000, Math.max(300, Math.round(ml)));
}

function clampSlotMl(ml: number): number {
  if (!Number.isFinite(ml)) {
    return 250;
  }
  return Math.min(2000, Math.max(50, Math.round(ml)));
}

function generateWaterSlots(
  dailyGoalMl: number,
  wakeTime: string,
  sleepTime: string
): WaterSlot[] {
  const wakeMin = parseTimeToMinutes(wakeTime);
  let sleepMin = parseTimeToMinutes(sleepTime);
  if (sleepMin <= wakeMin) {
    sleepMin += 1440;
  }
  const awakeMinutes = sleepMin - wakeMin;
  if (awakeMinutes < 60) {
    return [
      {
        id: `slot-${Date.now()}-0`,
        time: formatMinutesToHHMM(wakeMin),
        targetMl: dailyGoalMl,
      },
    ];
  }

  // Keep gentle padding after waking and before sleeping
  const startPadding = awakeMinutes >= 240 ? 20 : 10;
  const endPadding = awakeMinutes >= 240 ? 60 : 15;
  const windowStart = wakeMin + startPadding;
  const windowEnd = sleepMin - endPadding;
  const usableWindow = Math.max(30, windowEnd - windowStart);

  // Target roughly one reminder every 2 hours (between 4 and 8 slots when awake time allows)
  const slotCount = Math.min(8, Math.max(3, Math.round(awakeMinutes / 120)));
  const step = slotCount > 1 ? usableWindow / (slotCount - 1) : 0;

  // Round each slot cleanly to nearest 10 ml while preserving exact sum === dailyGoalMl
  const baseTen = Math.floor(dailyGoalMl / (slotCount * 10)) * 10;
  let remaining = dailyGoalMl - baseTen * slotCount;

  const slots: WaterSlot[] = [];
  for (let i = 0; i < slotCount; i++) {
    const rawTime = Math.round((windowStart + i * step) / 5) * 5;
    let amount = baseTen;
    if (remaining >= 10) {
      amount += 10;
      remaining -= 10;
    } else if (i === slotCount - 1 && remaining > 0) {
      amount += remaining;
      remaining = 0;
    }
    slots.push({
      id: `slot-${i}-${formatMinutesToHHMM(rawTime)}`,
      time: formatMinutesToHHMM(rawTime),
      targetMl: amount,
    });
  }

  // Safety: absorb any residual ml on the last slot
  const sum = slots.reduce((acc, s) => acc + s.targetMl, 0);
  if (sum !== dailyGoalMl && slots.length > 0) {
    slots[slots.length - 1].targetMl += dailyGoalMl - sum;
  }

  return slots;
}

function loadInitialSettings(): WaterSettings {
  const defaultWake = '08:00';
  const defaultSleep = '23:00';
  const defaultGoal = 2000;
  const fallback: WaterSettings = {
    dailyGoalMl: defaultGoal,
    wakeTime: defaultWake,
    sleepTime: defaultSleep,
    slots: generateWaterSlots(defaultGoal, defaultWake, defaultSleep),
  };

  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as {
      dailyGoalMl?: unknown;
      wakeTime?: unknown;
      sleepTime?: unknown;
      slots?: unknown;
    };
    const dailyGoalMl =
      typeof parsed.dailyGoalMl === 'number' ? clampGoal(parsed.dailyGoalMl) : defaultGoal;
    const wakeTime = isValidTimeString(parsed.wakeTime) ? parsed.wakeTime : defaultWake;
    const sleepTime = isValidTimeString(parsed.sleepTime) ? parsed.sleepTime : defaultSleep;

    const validSlots = Array.isArray(parsed.slots)
      ? parsed.slots.filter((slot): slot is WaterSlot => {
          if (typeof slot !== 'object' || slot === null) {
            return false;
          }
          const obj = slot as Record<string, unknown>;
          return (
            typeof obj.id === 'string' &&
            isValidTimeString(obj.time) &&
            typeof obj.targetMl === 'number' &&
            Number.isFinite(obj.targetMl) &&
            obj.targetMl > 0
          );
        })
      : [];

    return {
      dailyGoalMl,
      wakeTime,
      sleepTime,
      slots:
        validSlots.length > 0
          ? validSlots.map((s) => ({ ...s, targetMl: clampSlotMl(s.targetMl) }))
          : generateWaterSlots(dailyGoalMl, wakeTime, sleepTime),
    };
  } catch {
    return fallback;
  }
}

function createEmptyDaily(dateKey: string): DailyWaterRecord {
  return {
    dateKey,
    logs: [],
    completedSlotIds: [],
  };
}

function loadDailyRecord(todayKey: string): DailyWaterRecord {
  try {
    const raw = window.localStorage.getItem(DAILY_KEY);
    if (!raw) {
      return createEmptyDaily(todayKey);
    }
    const parsed = JSON.parse(raw) as {
      dateKey?: unknown;
      logs?: unknown;
      completedSlotIds?: unknown;
    };
    // Strictly isolate today's logs: never merge records from previous days
    if (parsed.dateKey !== todayKey) {
      return createEmptyDaily(todayKey);
    }
    const logs = Array.isArray(parsed.logs)
      ? parsed.logs.filter((entry): entry is WaterLog => {
          if (typeof entry !== 'object' || entry === null) {
            return false;
          }
          const obj = entry as Record<string, unknown>;
          return (
            typeof obj.id === 'string' &&
            typeof obj.amountMl === 'number' &&
            Number.isFinite(obj.amountMl) &&
            obj.amountMl > 0 &&
            typeof obj.timeLabel === 'string'
          );
        })
      : [];
    const completedSlotIds = Array.isArray(parsed.completedSlotIds)
      ? parsed.completedSlotIds.filter((id): id is string => typeof id === 'string')
      : [];
    return {
      dateKey: todayKey,
      logs,
      completedSlotIds,
    };
  } catch {
    return createEmptyDaily(todayKey);
  }
}

function loadNotifiedIds(todayKey: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_KEY);
    if (!raw) {
      return new Set();
    }
    const parsed = JSON.parse(raw) as { dateKey?: unknown; ids?: unknown };
    if (parsed.dateKey !== todayKey || !Array.isArray(parsed.ids)) {
      return new Set();
    }
    return new Set(parsed.ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function saveNotifiedIds(todayKey: string, ids: Set<string>): void {
  try {
    window.localStorage.setItem(
      NOTIFIED_KEY,
      JSON.stringify({ dateKey: todayKey, ids: Array.from(ids) })
    );
  } catch {
    // Ignore storage errors
  }
}

function getNotificationSupport(): 'unsupported' | NotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

function isSlotDue(slotTime: string, wakeTime: string, sleepTime: string, nowMin: number): boolean {
  const wakeMin = parseTimeToMinutes(wakeTime);
  let sleepMin = parseTimeToMinutes(sleepTime);
  let slotMin = parseTimeToMinutes(slotTime);
  let current = nowMin;

  if (sleepMin <= wakeMin) {
    sleepMin += 1440;
    if (slotMin < wakeMin) {
      slotMin += 1440;
    }
    if (current < wakeMin) {
      current += 1440;
    }
  }
  return current >= slotMin && current <= sleepMin + 120;
}

export function WaterTrackerView() {
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());
  const [settings, setSettings] = useState<WaterSettings>(loadInitialSettings);
  const [daily, setDaily] = useState<DailyWaterRecord>(() => loadDailyRecord(getLocalDateKey()));

  // Editable goal & schedule drafts
  const [goalDraft, setGoalDraft] = useState(String(settings.dailyGoalMl));
  const [wakeDraft, setWakeDraft] = useState(settings.wakeTime);
  const [sleepDraft, setSleepDraft] = useState(settings.sleepTime);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  // Custom water log input
  const [customMlInput, setCustomMlInput] = useState('');
  const [logNotice, setLogNotice] = useState<string | null>(null);

  // Inline slot edit state
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editSlotTime, setEditSlotTime] = useState('');
  const [editSlotMl, setEditSlotMl] = useState('');

  // Confirm reset today's logs without window.confirm
  const [confirmReset, setConfirmReset] = useState(false);

  // Live clock + honest browser notification state
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [notifStatus, setNotifStatus] = useState<'unsupported' | NotificationPermission>(
    getNotificationSupport
  );
  const [notifMessage, setNotifMessage] = useState<string | null>(null);
  const notifiedIdsRef = useRef<Set<string>>(loadNotifiedIds(todayKey));

  // Persist settings
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  // Persist today's record
  useEffect(() => {
    try {
      window.localStorage.setItem(DAILY_KEY, JSON.stringify(daily));
    } catch {
      // Ignore storage errors
    }
  }, [daily]);

  // Check date rollover and live clock every 30s (plus on window focus)
  useEffect(() => {
    const syncClockAndDate = () => {
      const now = new Date();
      const nextDateKey = getLocalDateKey(now);
      const nextNowMin = now.getHours() * 60 + now.getMinutes();
      setNowMinutes(nextNowMin);

      if (nextDateKey !== todayKey) {
        setTodayKey(nextDateKey);
        setDaily(createEmptyDaily(nextDateKey));
        notifiedIdsRef.current = new Set();
        saveNotifiedIds(nextDateKey, notifiedIdsRef.current);
      }
    };

    const intervalId = window.setInterval(syncClockAndDate, 30000);
    window.addEventListener('focus', syncClockAndDate);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncClockAndDate);
    };
  }, [todayKey]);

  // Trigger a foreground-only browser notification when permission is granted and slot time hits
  useEffect(() => {
    if (notifStatus !== 'granted') {
      return;
    }
    const nowHHMM = formatMinutesToHHMM(nowMinutes);
    for (const slot of settings.slots) {
      if (
        slot.time === nowHHMM &&
        !daily.completedSlotIds.includes(slot.id) &&
        !notifiedIdsRef.current.has(`${todayKey}:${slot.id}`)
      ) {
        try {
          new window.Notification('LifeMate 喝水提醒', {
            body: `到 ${slot.time} 囉！建議喝水 ${slot.targetMl} ml，照顧一下自己。`,
          });
          notifiedIdsRef.current.add(`${todayKey}:${slot.id}`);
          saveNotifiedIds(todayKey, notifiedIdsRef.current);
        } catch {
          setNotifMessage('此瀏覽器環境限制發送系統通知，請直接在本頁查看提醒時段。');
        }
      }
    }
  }, [nowMinutes, notifStatus, settings.slots, daily.completedSlotIds, todayKey]);

  const totalDrankMl = daily.logs.reduce((sum, entry) => sum + entry.amountMl, 0);
  const progressPercent = Math.round((totalDrankMl / settings.dailyGoalMl) * 100);
  const progressBarWidth = Math.min(100, Math.max(0, (totalDrankMl / settings.dailyGoalMl) * 100));
  const remainingMl = Math.max(0, settings.dailyGoalMl - totalDrankMl);
  const goalReached = totalDrankMl >= settings.dailyGoalMl;
  const completedCount = settings.slots.filter((s) =>
    daily.completedSlotIds.includes(s.id)
  ).length;
  const slotSumMl = settings.slots.reduce((sum, s) => sum + s.targetMl, 0);

  const handleApplyGoalAndPlan = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedGoal = Number(goalDraft);
    if (!Number.isFinite(parsedGoal) || parsedGoal < 300 || parsedGoal > 6000) {
      setPlanNotice('每日目標請輸入 300 到 6000 ml 之間的數值。');
      return;
    }
    if (!isValidTimeString(wakeDraft) || !isValidTimeString(sleepDraft)) {
      setPlanNotice('請選擇正確的起床與睡覺時間。');
      return;
    }

    const nextGoal = Math.round(parsedGoal);
    const nextSlots = generateWaterSlots(nextGoal, wakeDraft, sleepDraft);
    setSettings({
      dailyGoalMl: nextGoal,
      wakeTime: wakeDraft,
      sleepTime: sleepDraft,
      slots: nextSlots,
    });
    const freshKey = getLocalDateKey();
    if (freshKey !== todayKey) {
      setTodayKey(freshKey);
      setDaily(createEmptyDaily(freshKey));
      notifiedIdsRef.current = new Set();
      saveNotifiedIds(freshKey, notifiedIdsRef.current);
    } else {
      // Clear obsolete slot IDs after regenerating schedule
      setDaily((prev) => ({
        ...prev,
        completedSlotIds: [],
      }));
    }
    setEditingSlotId(null);
    setPlanNotice(`已重新產生 ${nextSlots.length} 個喝水時段，總計分配 ${nextGoal} ml。`);
  };

  const handleUpdateGoalOnly = () => {
    const parsedGoal = Number(goalDraft);
    if (!Number.isFinite(parsedGoal) || parsedGoal < 300 || parsedGoal > 6000) {
      setPlanNotice('每日目標請輸入 300 到 6000 ml 之間的數值。');
      return;
    }
    setSettings((prev) => ({
      ...prev,
      dailyGoalMl: Math.round(parsedGoal),
    }));
    setPlanNotice(`已更新每日目標為 ${Math.round(parsedGoal)} ml。如需重新分配各時段，可點擊「重新產生計畫」。`);
  };

  const addWaterLog = (amountMl: number) => {
    const now = new Date();
    const currentKey = getLocalDateKey(now);
    const newEntry: WaterLog = {
      id: `water-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      amountMl: Math.round(amountMl),
      timeLabel: formatNowTime(now),
    };

    if (currentKey !== todayKey) {
      setTodayKey(currentKey);
      setDaily({
        dateKey: currentKey,
        logs: [newEntry],
        completedSlotIds: [],
      });
    } else {
      setDaily((prev) => ({
        ...prev,
        logs: [newEntry, ...prev.logs],
      }));
    }
    setLogNotice(null);
    setConfirmReset(false);
  };

  const handleCustomLogSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = Number(customMlInput);
    if (!Number.isFinite(parsed) || parsed < 10 || parsed > 2000) {
      setLogNotice('單次飲水量請輸入 10 到 2000 ml 之間的數值。');
      return;
    }
    addWaterLog(parsed);
    setCustomMlInput('');
  };

  const handleDeleteLog = (id: string) => {
    const currentKey = getLocalDateKey();
    if (currentKey !== todayKey) {
      setTodayKey(currentKey);
      setDaily(createEmptyDaily(currentKey));
      notifiedIdsRef.current = new Set();
      saveNotifiedIds(currentKey, notifiedIdsRef.current);
      return;
    }
    setDaily((prev) => ({
      ...prev,
      logs: prev.logs.filter((entry) => entry.id !== id),
    }));
  };

  const handleToggleSlotDone = (slotId: string) => {
    const currentKey = getLocalDateKey();
    if (currentKey !== todayKey) {
      setTodayKey(currentKey);
      setDaily({
        dateKey: currentKey,
        logs: [],
        completedSlotIds: [slotId],
      });
      notifiedIdsRef.current = new Set();
      saveNotifiedIds(currentKey, notifiedIdsRef.current);
      return;
    }
    setDaily((prev) => {
      const exists = prev.completedSlotIds.includes(slotId);
      return {
        ...prev,
        completedSlotIds: exists
          ? prev.completedSlotIds.filter((id) => id !== slotId)
          : [...prev.completedSlotIds, slotId],
      };
    });
  };

  const startEditSlot = (slot: WaterSlot) => {
    setEditingSlotId(slot.id);
    setEditSlotTime(slot.time);
    setEditSlotMl(String(slot.targetMl));
    setPlanNotice(null);
  };

  const cancelEditSlot = () => {
    setEditingSlotId(null);
    setEditSlotTime('');
    setEditSlotMl('');
  };

  const saveEditSlot = (slotId: string) => {
    if (!isValidTimeString(editSlotTime)) {
      setPlanNotice('請選擇正確的提醒時間。');
      return;
    }
    const parsedMl = Number(editSlotMl);
    if (!Number.isFinite(parsedMl) || parsedMl < 50 || parsedMl > 2000) {
      setPlanNotice('單一時段建議飲水量請輸入 50 到 2000 ml。');
      return;
    }

    setSettings((prev) => ({
      ...prev,
      slots: prev.slots
        .map((slot) =>
          slot.id === slotId
            ? { ...slot, time: editSlotTime, targetMl: Math.round(parsedMl) }
            : slot
        )
        .sort(
          (a, b) =>
            getSlotAnchorMinutes(a.time, prev.wakeTime, prev.sleepTime) -
            getSlotAnchorMinutes(b.time, prev.wakeTime, prev.sleepTime)
        ),
    }));
    cancelEditSlot();
    setPlanNotice('已更新該時段的提醒時間與建議飲水量。');
  };

  const handleResetToday = () => {
    const freshKey = getLocalDateKey();
    setTodayKey(freshKey);
    setDaily(createEmptyDaily(freshKey));
    notifiedIdsRef.current = new Set();
    saveNotifiedIds(freshKey, notifiedIdsRef.current);
    setConfirmReset(false);
    setLogNotice(null);
  };

  const handleRequestNotification = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifStatus('unsupported');
      setNotifMessage('此瀏覽器不支援通知功能，無法自動發送提醒。');
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setNotifStatus(result);
      if (result === 'granted') {
        setNotifMessage(
          '已允許本頁通知。僅在開啟此頁面期間可嘗試提醒，瀏覽器關閉後不支援背景定時推播。'
        );
      } else if (result === 'denied') {
        setNotifMessage('已拒絕通知權限。你仍可在本頁清楚查看各時段喝水提醒並手動標記完成。');
      }
    } catch {
      setNotifMessage('目前瀏覽器環境無法啟用系統通知，請直接在本頁查看喝水提醒。');
    }
  };

  return (
    <div className="animate-page-enter flex flex-1 flex-col gap-6 sm:gap-8">
      {/* Top Progress Overview Card */}
      <section
        aria-label="今日喝水進度"
        className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-8 card-soft-shadow"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-eucalyptus-soft)] text-[var(--color-eucalyptus-ink)]"
              aria-hidden="true"
            >
              <Droplets className="h-6 w-6" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-[1.3rem] sm:text-[1.4rem] font-bold text-[var(--color-ink)]">
                今日喝水進度
              </h2>
              <p className="text-[0.86rem] text-[var(--color-ink-muted)] tabular-nums">
                日期：{formatDisplayDateFromKey(todayKey)}（每天自動重新紀錄）
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-[1.8rem] sm:text-[2.1rem] font-bold leading-none tabular-nums text-[var(--color-sage)]">
              {totalDrankMl}
              <span className="ml-1 text-[1rem] font-semibold text-[var(--color-ink-muted)]">
                / {settings.dailyGoalMl} ml
              </span>
            </p>
            <p className="mt-1.5 text-[0.9rem] font-medium tabular-nums text-[var(--color-ink-muted)]">
              進度 {progressPercent}% · {goalReached ? '已達成目標' : `還差 ${remainingMl} ml`}
            </p>
          </div>
        </div>

        {/* Rounded sage-green progress bar */}
        <div
          className="h-4 w-full overflow-hidden rounded-full bg-[var(--color-cream-soft)]"
          role="progressbar"
          aria-valuenow={Math.min(100, progressPercent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="今日喝水進度百分比"
        >
          <div
            className="h-full rounded-full bg-[var(--color-sage)] transition-all duration-300 ease-out"
            style={{ width: `${progressBarWidth}%` }}
          />
        </div>

        {/* Goal reached encouragement message */}
        {goalReached && (
          <div
            role="status"
            className="animate-page-enter rounded-2xl bg-[var(--color-sage-soft)] px-4.5 py-3.5 text-[0.95rem] font-semibold text-[var(--color-ink)]"
          >
            太棒了！你已經達成今天的喝水目標，記得繼續保持溫和補水喔！
          </div>
        )}

        {/* Quick log buttons + custom ml input */}
        <div className="flex flex-col gap-3 pt-1">
          <p className="text-[0.92rem] font-semibold text-[var(--color-ink)]">
            快速紀錄喝水量
          </p>
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5 sm:max-w-md">
            {[100, 200, 300].map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => addWaterLog(amount)}
                className="inline-flex min-h-[48px] items-center justify-center gap-1 rounded-2xl bg-[var(--color-sage)] px-2 sm:px-3 text-[0.88rem] sm:text-[0.95rem] font-semibold tabular-nums text-white whitespace-nowrap btn-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-hover)] active:scale-[0.97] active:bg-[var(--color-sage-active)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                <span>{amount} ml</span>
              </button>
            ))}
          </div>

          <form onSubmit={handleCustomLogSubmit} className="mt-1 flex gap-2.5 sm:max-w-md">
            <label htmlFor="custom-water-ml" className="sr-only">
              自行輸入飲水量（ml）
            </label>
            <div className="relative flex min-w-0 flex-1 items-center">
              <input
                id="custom-water-ml"
                type="number"
                min={10}
                max={2000}
                step={10}
                value={customMlInput}
                onChange={(event) => {
                  setCustomMlInput(event.target.value);
                  if (logNotice) {
                    setLogNotice(null);
                  }
                }}
                placeholder="自行輸入 ml，例如 250"
                className="min-h-[46px] w-full rounded-2xl bg-[var(--color-cream)] pl-4 pr-12 text-[0.95rem] tabular-nums text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/75 border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
              />
              <span className="pointer-events-none absolute right-4 text-[0.84rem] text-[var(--color-ink-muted)]">
                ml
              </span>
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[46px] items-center justify-center rounded-2xl bg-[var(--color-cream-soft)] px-5 text-[0.94rem] font-semibold text-[var(--color-sage)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--color-sage-soft)] active:scale-[0.98] cursor-pointer"
            >
              紀錄
            </button>
          </form>

          {logNotice && (
            <p role="status" className="text-[0.86rem] font-medium text-[#9e473e]">
              {logNotice}
            </p>
          )}
        </div>
      </section>

      {/* Main 2-column grid: Schedule Plan (left) & Today's Logs + Settings (right) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-8">
        {/* Left: Segmented Water Schedule & Reminders */}
        <section
          aria-label="分段喝水計畫與提醒"
          className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-7 card-soft-shadow"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-[1.25rem] font-bold text-[var(--color-ink)]">
              分段喝水計畫
            </h2>
            <span className="text-[0.85rem] font-medium text-[var(--color-ink-muted)] tabular-nums">
              已完成 {completedCount} / {settings.slots.length} 個時段
            </span>
          </div>

          {/* Goal + wake/sleep form */}
          <form onSubmit={handleApplyGoalAndPlan} className="flex flex-col gap-4 rounded-2xl bg-[var(--color-cream)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="water-goal-input" className="text-[0.82rem] font-semibold text-[var(--color-ink)]">
                  每日目標（ml）
                </label>
                <input
                  id="water-goal-input"
                  type="number"
                  min={300}
                  max={6000}
                  step={50}
                  value={goalDraft}
                  onChange={(event) => {
                    setGoalDraft(event.target.value);
                    setPlanNotice(null);
                  }}
                  className="min-h-[44px] w-full rounded-xl bg-[var(--color-surface)] px-3 text-[0.95rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="water-wake-input" className="text-[0.82rem] font-semibold text-[var(--color-ink)]">
                  起床時間
                </label>
                <input
                  id="water-wake-input"
                  type="time"
                  value={wakeDraft}
                  onChange={(event) => {
                    if (event.target.value) {
                      setWakeDraft(event.target.value);
                      setPlanNotice(null);
                    }
                  }}
                  className="min-h-[44px] w-full rounded-xl bg-[var(--color-surface)] px-3 text-[0.95rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="water-sleep-input" className="text-[0.82rem] font-semibold text-[var(--color-ink)]">
                  睡覺時間
                </label>
                <input
                  id="water-sleep-input"
                  type="time"
                  value={sleepDraft}
                  onChange={(event) => {
                    if (event.target.value) {
                      setSleepDraft(event.target.value);
                      setPlanNotice(null);
                    }
                  }}
                  className="min-h-[44px] w-full rounded-xl bg-[var(--color-surface)] px-3 text-[0.95rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center rounded-xl bg-[var(--color-sage)] px-4.5 text-[0.9rem] font-semibold text-white whitespace-nowrap btn-soft-shadow transition-colors hover:bg-[var(--color-sage-hover)] active:scale-[0.98] cursor-pointer"
              >
                重新產生計畫
              </button>
              <button
                type="button"
                onClick={handleUpdateGoalOnly}
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center rounded-xl bg-[var(--color-surface)] px-4 text-[0.9rem] font-semibold text-[var(--color-sage)] whitespace-nowrap border border-[var(--color-sage-muted)]/80 transition-colors hover:bg-[var(--color-sage-soft)] cursor-pointer"
              >
                僅更新目標
              </button>
            </div>
            {(goalDraft !== String(settings.dailyGoalMl) ||
              wakeDraft !== settings.wakeTime ||
              sleepDraft !== settings.sleepTime) && (
              <p className="text-[0.8rem] font-medium text-[#8c5a18]">
                設定尚有未套用的變更，請點擊「重新產生計畫」或「僅更新目標」。
              </p>
            )}
          </form>

          {planNotice && (
            <p role="status" className="text-[0.86rem] font-medium text-[var(--color-ink-muted)]">
              {planNotice}
            </p>
          )}

          {/* Honest Browser Notification status */}
          <div className="flex flex-col gap-2 rounded-2xl bg-[var(--color-cream-soft)]/80 px-4 py-3.5 text-[0.86rem] text-[var(--color-ink-muted)]">
            <div className="flex items-start gap-2.5">
              {notifStatus === 'unsupported' || notifStatus === 'denied' ? (
                <BellOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8c5a18]" strokeWidth={2.1} aria-hidden="true" />
              ) : (
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-sage)]" strokeWidth={2.1} aria-hidden="true" />
              )}
              <div className="flex-1 leading-relaxed">
                {notifStatus === 'unsupported' ? (
                  <p>
                    目前瀏覽器不支援背景通知，無法自動發送推播提醒；請直接在本頁查看各時段提醒並手動標記完成。
                  </p>
                ) : notifStatus === 'denied' ? (
                  <p>
                    瀏覽器通知權限已關閉，無法發送提醒；你仍可在下方時段清單手動追蹤完成狀態。
                  </p>
                ) : notifStatus === 'granted' ? (
                  <p>
                    已開啟「頁面開啟期間」通知提醒；關閉網頁後瀏覽器不支援背景定時推播。
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p>
                      網頁關閉後不支援背景通知；開啟權限後，僅在停留於此頁面時可提醒。
                    </p>
                    <button
                      type="button"
                      onClick={handleRequestNotification}
                      className="inline-flex min-h-[38px] w-fit items-center justify-center rounded-xl bg-[var(--color-surface)] px-3.5 text-[0.82rem] font-semibold text-[var(--color-sage)] whitespace-nowrap shrink-0 border border-[var(--color-sage-muted)]/80 hover:bg-[var(--color-sage-soft)] cursor-pointer"
                    >
                      開啟頁面提醒
                    </button>
                  </div>
                )}
                {notifMessage && (
                  <p className="mt-1 font-medium text-[var(--color-ink)]">{notifMessage}</p>
                )}
              </div>
            </div>
          </div>

          <p className="text-[0.82rem] text-[var(--color-ink-muted)] tabular-nums">
            各時段建議總計：{slotSumMl} ml
            {slotSumMl !== settings.dailyGoalMl && `（與每日目標 ${settings.dailyGoalMl} ml 相差 ${Math.abs(slotSumMl - settings.dailyGoalMl)} ml）`}
          </p>

          {/* Editable slots list */}
          <ul className="divide-y divide-[rgba(89,118,85,0.1)]" aria-label="喝水提醒時段列表">
            {settings.slots.map((slot) => {
              const isDone = daily.completedSlotIds.includes(slot.id);
              const isDue = !isDone && isSlotDue(slot.time, settings.wakeTime, settings.sleepTime, nowMinutes);
              const isEditing = editingSlotId === slot.id;

              return (
                <li key={slot.id} className="py-3">
                  {isEditing ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <input
                          type="time"
                          value={editSlotTime}
                          onChange={(event) => setEditSlotTime(event.target.value)}
                          aria-label="修改提醒時間"
                          className="min-h-[44px] w-full sm:w-auto min-w-0 rounded-xl bg-[var(--color-cream)] px-3 text-[0.94rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage)] focus:outline-none"
                        />
                        <div className="relative flex items-center min-w-0">
                          <input
                            type="number"
                            min={50}
                            max={2000}
                            step={10}
                            value={editSlotMl}
                            onChange={(event) => setEditSlotMl(event.target.value)}
                            aria-label="修改建議飲水量"
                            className="min-h-[44px] w-full sm:w-[104px] rounded-xl bg-[var(--color-cream)] pl-3 pr-9 text-[0.94rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage)] focus:outline-none"
                          />
                          <span className="pointer-events-none absolute right-3 text-[0.8rem] text-[var(--color-ink-muted)]">
                            ml
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => saveEditSlot(slot.id)}
                          aria-label="儲存時段修改"
                          className="inline-flex min-h-[44px] min-w-[44px] flex-1 sm:flex-none items-center justify-center rounded-xl bg-[var(--color-sage)] text-white hover:bg-[var(--color-sage-hover)] cursor-pointer"
                        >
                          <Check className="h-4.5 w-4.5" strokeWidth={2.4} />
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditSlot}
                          aria-label="取消時段修改"
                          className="inline-flex min-h-[44px] min-w-[44px] flex-1 sm:flex-none items-center justify-center rounded-xl bg-[var(--color-cream-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                        >
                          <X className="h-4.5 w-4.5" strokeWidth={2.2} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleSlotDone(slot.id)}
                        aria-pressed={isDone}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-xl pr-2 text-left transition-colors hover:bg-[var(--color-cream)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer"
                      >
                        {isDone ? (
                          <CheckCircle2
                            className="h-5.5 w-5.5 shrink-0 text-[var(--color-sage)]"
                            strokeWidth={2.1}
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="h-5.5 w-5.5 shrink-0 text-[var(--color-sage-muted)]"
                            strokeWidth={2.1}
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span
                              className={`text-[0.98rem] font-bold tabular-nums ${
                                isDone
                                  ? 'text-[var(--color-ink-muted)] line-through'
                                  : 'text-[var(--color-ink)]'
                              }`}
                            >
                              {slot.time}
                            </span>
                            <span
                              className={`text-[0.94rem] font-medium tabular-nums ${
                                isDone ? 'text-[var(--color-ink-muted)]' : 'text-[var(--color-sage)]'
                              }`}
                            >
                              建議 {slot.targetMl} ml
                            </span>
                          </div>
                          <p className="text-[0.8rem] text-[var(--color-ink-muted)]">
                            {isDone ? (
                              '已完成'
                            ) : isDue ? (
                              <span className="font-semibold text-[#8c5a18]">
                                未完成 · 已到提醒時間
                              </span>
                            ) : (
                              '未完成'
                            )}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditSlot(slot)}
                        aria-label={`修改 ${slot.time} 喝水提醒`}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sage-soft)] hover:text-[var(--color-sage)] cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={2} />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {/* Right: Today's Water Intake Log */}
        <section
          aria-label="今日飲水紀錄"
          className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-7 card-soft-shadow"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[1.25rem] font-bold text-[var(--color-ink)]">
              今日飲水紀錄
            </h2>
            <span className="text-[0.85rem] font-medium text-[var(--color-ink-muted)] tabular-nums">
              共 {daily.logs.length} 筆
            </span>
          </div>

          {daily.logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--color-cream)] px-5 py-12 text-center">
              <div
                className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-eucalyptus-soft)] text-[var(--color-eucalyptus-ink)]"
                aria-hidden="true"
              >
                <Clock className="h-6 w-6" strokeWidth={2} />
              </div>
              <p className="text-[0.96rem] font-semibold text-[var(--color-ink)]">
                今天還沒有喝水紀錄
              </p>
              <p className="mt-1 text-[0.86rem] text-[var(--color-ink-muted)]">
                點選上方快速按鈕，或自行輸入 ml 開始今天的補水吧！
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[rgba(89,118,85,0.1)]" aria-label="當日飲水紀錄列表">
              {daily.logs.map((entry) => (
                <li
                  key={entry.id}
                  className="flex min-h-[52px] items-center justify-between gap-3 py-1.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-[0.9rem] font-medium tabular-nums text-[var(--color-ink-muted)]">
                      {entry.timeLabel}
                    </span>
                    <span className="text-[1rem] font-bold tabular-nums text-[var(--color-ink)]">
                      {entry.amountMl} ml
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDeleteLog(entry.id)}
                    aria-label={`刪除 ${entry.timeLabel} 的 ${entry.amountMl} ml 紀錄`}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[#f7ebe8] hover:text-[#9e473e] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Reset today's record with gentle inline confirmation */}
          <div className="pt-2 border-t border-[rgba(89,118,85,0.1)]">
            {confirmReset ? (
              <div className="flex flex-col gap-2.5 rounded-2xl bg-[#f9efec] p-3.5 text-[0.88rem] text-[#7c3730]">
                <p className="font-semibold">確定要清空今天的喝水紀錄與時段完成標記嗎？</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleResetToday}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-[#9e473e] px-3 text-[0.86rem] font-semibold text-white cursor-pointer"
                  >
                    確定重新開始
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-[var(--color-surface)] px-3 text-[0.86rem] font-semibold text-[var(--color-ink)] cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--color-cream-soft)] px-4 text-[0.9rem] font-semibold text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sage-soft)] hover:text-[var(--color-sage)] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                <span>重新開始今日紀錄</span>
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
