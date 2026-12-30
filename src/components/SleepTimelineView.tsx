import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bath,
  BedDouble,
  Check,
  Clock,
  ListTodo,
  Moon,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

const STORAGE_KEY = 'lifemate_sleep_planner_v1';
const PLAN_STORAGE_KEY = 'lifemate_sleep_planner_plan_v1';

type PlanItemKind = 'dinner' | 'shower' | 'todo';
type Priority = 'high' | 'medium' | 'low';

interface PlanItem {
  id: string;
  kind: PlanItemKind;
  title: string;
  minutes: number;
  priority: Priority;
}

interface StoredPlannerState {
  bedtime: string;
  windDownMinutes: number;
  items: PlanItem[];
}

interface TimelineEntry {
  id: string;
  title: string;
  kind: PlanItemKind | 'winddown' | 'bedtime';
  priority?: Priority;
  originalMinutes: number;
  allocatedMinutes: number;
  isShortened: boolean;
  startOffsetMin: number; // minutes relative to local midnight of "today"
  endOffsetMin: number;
  crossesMidnightStart: boolean;
  crossesMidnightEnd: boolean;
}

interface DeferredItem {
  id: string;
  title: string;
  kind: PlanItemKind | 'winddown';
  priority?: Priority;
  originalMinutes: number;
  reason: string;
}

interface ComputedPlan {
  mode: 'normal' | 'remaining';
  calculatedAtLabel: string;
  nowMinutes: number;
  bedtimeMinutes: number;
  suggestedStartMinutes: number;
  totalOriginalMinutes: number;
  availableMinutes: number;
  shortageMinutes: number;
  spareBufferMinutes: number;
  entries: TimelineEntry[];
  deferredItems: DeferredItem[];
}

const PRIORITY_ORDER: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const PRIORITY_LABEL: Record<Priority, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

function createDefaultItems(): PlanItem[] {
  return [
    { id: 'routine-dinner', kind: 'dinner', title: '晚餐', minutes: 45, priority: 'high' },
    { id: 'routine-shower', kind: 'shower', title: '洗澡', minutes: 30, priority: 'high' },
    { id: 'todo-default-1', kind: 'todo', title: '整理筆記／寫作業', minutes: 60, priority: 'high' },
    { id: 'todo-default-2', kind: 'todo', title: '複習明天的課程', minutes: 30, priority: 'medium' },
  ];
}

function createTodoId(): string {
  return `todo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function clampMinutes(value: number, fallback = 30, allowZero = false): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const min = allowZero ? 0 : 5;
  return Math.min(360, Math.max(min, Math.round(value)));
}

function isValidPriority(value: unknown): value is Priority {
  return value === 'high' || value === 'medium' || value === 'low';
}

function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

function loadInitialState(): StoredPlannerState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        bedtime: '23:30',
        windDownMinutes: 30,
        items: createDefaultItems(),
      };
    }
    const parsed = JSON.parse(raw) as {
      bedtime?: unknown;
      windDownMinutes?: unknown;
      items?: unknown;
    };
    const bedtime = isValidTimeString(parsed.bedtime) ? parsed.bedtime : '23:30';
    const windDownMinutes =
      typeof parsed.windDownMinutes === 'number'
        ? clampMinutes(parsed.windDownMinutes, 30, true)
        : 30;
    const validItems = Array.isArray(parsed.items)
      ? parsed.items.filter(
          (
            item
          ): item is {
            id: string;
            kind: PlanItemKind;
            title: string;
            minutes: number;
            priority?: unknown;
          } => {
            if (typeof item !== 'object' || item === null) {
              return false;
            }
            const obj = item as Record<string, unknown>;
            return (
              typeof obj.id === 'string' &&
              (obj.kind === 'dinner' || obj.kind === 'shower' || obj.kind === 'todo') &&
              typeof obj.title === 'string' &&
              obj.title.trim().length > 0 &&
              typeof obj.minutes === 'number' &&
              Number.isFinite(obj.minutes)
            );
          }
        )
      : [];

    if (validItems.length === 0) {
      return {
        bedtime,
        windDownMinutes,
        items: createDefaultItems(),
      };
    }

    const hasDinner = validItems.some((item) => item.kind === 'dinner');
    const hasShower = validItems.some((item) => item.kind === 'shower');
    const normalizedItems: PlanItem[] = validItems.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title.trim(),
      minutes: clampMinutes(item.minutes, 30, item.kind !== 'todo'),
      priority:
        item.kind !== 'todo'
          ? 'high'
          : isValidPriority(item.priority)
            ? item.priority
            : 'medium',
    }));
    if (!hasShower) {
      normalizedItems.unshift({
        id: 'routine-shower',
        kind: 'shower',
        title: '洗澡',
        minutes: 30,
        priority: 'high',
      });
    }
    if (!hasDinner) {
      normalizedItems.unshift({
        id: 'routine-dinner',
        kind: 'dinner',
        title: '晚餐',
        minutes: 45,
        priority: 'high',
      });
    }

    return {
      bedtime,
      windDownMinutes,
      items: normalizedItems,
    };
  } catch {
    return {
      bedtime: '23:30',
      windDownMinutes: 30,
      items: createDefaultItems(),
    };
  }
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function formatOffsetTime(offsetMin: number): { label: string; isNextDay: boolean; isPrevDay: boolean } {
  const dayMod = 1440;
  const isNextDay = offsetMin >= dayMod;
  const isPrevDay = offsetMin < 0;
  const normalized = ((offsetMin % dayMod) + dayMod) % dayMod;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return {
    label: `${hh}:${mm}`,
    isNextDay,
    isPrevDay,
  };
}

function formatDuration(totalMin: number): string {
  const abs = Math.max(0, Math.round(totalMin));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) {
    return `${m} 分鐘`;
  }
  if (m === 0) {
    return `${h} 小時`;
  }
  return `${h} 小時 ${m} 分鐘`;
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface StoredPlanPayload {
  dateKey: string;
  plan: ComputedPlan;
  isDirty: boolean;
}

function loadInitialPlan(): { plan: ComputedPlan | null; isDirty: boolean } {
  try {
    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) {
      return { plan: null, isDirty: false };
    }
    const parsed = JSON.parse(raw) as Partial<StoredPlanPayload>;
    if (parsed.dateKey !== getLocalDateKey()) {
      return { plan: null, isDirty: false };
    }
    const plan = parsed.plan;
    if (
      !plan ||
      typeof plan !== 'object' ||
      (plan.mode !== 'normal' && plan.mode !== 'remaining') ||
      !Array.isArray(plan.entries) ||
      !Array.isArray(plan.deferredItems) ||
      typeof plan.bedtimeMinutes !== 'number'
    ) {
      return { plan: null, isDirty: false };
    }
    return { plan, isDirty: Boolean(parsed.isDirty) };
  } catch {
    return { plan: null, isDirty: false };
  }
}

function allocateRoutineMinutes(
  routines: Array<{ id: string; title: string; kind: PlanItemKind | 'winddown'; original: number }>,
  available: number
): Map<string, number> {
  const allocated = new Map<string, number>();
  const active = routines.filter((r) => r.original > 0);
  const totalOriginal = active.reduce((sum, r) => sum + r.original, 0);

  if (available <= 0 || totalOriginal === 0) {
    for (const r of active) {
      allocated.set(r.id, 0);
    }
    return allocated;
  }

  if (totalOriginal <= available) {
    for (const r of active) {
      allocated.set(r.id, r.original);
    }
    return allocated;
  }

  // Scale down routines proportionally while keeping integer minutes summing <= available
  const scale = available / totalOriginal;
  let used = 0;
  const provisional = active.map((r) => {
    const raw = r.original * scale;
    const floored = Math.floor(raw);
    used += floored;
    return { ...r, minutes: floored, remainder: raw - floored };
  });

  // Distribute remaining single minutes to largest remainders
  let leftover = available - used;
  const byRemainder = [...provisional].sort((a, b) => b.remainder - a.remainder);
  for (const item of byRemainder) {
    if (leftover <= 0) {
      break;
    }
    if (item.minutes < item.original) {
      item.minutes += 1;
      leftover -= 1;
    }
  }

  for (const item of provisional) {
    allocated.set(item.id, item.minutes);
  }
  return allocated;
}

function computeSchedule(
  bedtimeStr: string,
  windDownMinutes: number,
  items: PlanItem[]
): ComputedPlan {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const rawBedtime = parseTimeToMinutes(bedtimeStr);

  // Treat early-morning bedtimes (00:00-05:59) entered during daytime/evening as next day
  const bedtimeMinutes =
    rawBedtime < 360 && nowMinutes >= 360 ? rawBedtime + 1440 : rawBedtime;

  const activeItems = items.filter((item) => item.minutes > 0);
  const totalOriginalMinutes =
    activeItems.reduce((sum, item) => sum + item.minutes, 0) + windDownMinutes;
  const availableMinutes = bedtimeMinutes - nowMinutes;
  const nowFormatted = formatOffsetTime(nowMinutes).label;

  // Normal backward scheduling mode when time is sufficient
  if (totalOriginalMinutes <= availableMinutes) {
    const suggestedStartMinutes = bedtimeMinutes - totalOriginalMinutes;
    const entries: TimelineEntry[] = [];
    let cursor = suggestedStartMinutes;

    for (const item of activeItems) {
      const startOffsetMin = cursor;
      const endOffsetMin = cursor + item.minutes;
      entries.push({
        id: item.id,
        title: item.title,
        kind: item.kind,
        priority: item.kind === 'todo' ? item.priority : undefined,
        originalMinutes: item.minutes,
        allocatedMinutes: item.minutes,
        isShortened: false,
        startOffsetMin,
        endOffsetMin,
        crossesMidnightStart: startOffsetMin >= 1440,
        crossesMidnightEnd: endOffsetMin >= 1440,
      });
      cursor = endOffsetMin;
    }

    if (windDownMinutes > 0) {
      entries.push({
        id: 'routine-winddown',
        title: '睡前放鬆',
        kind: 'winddown',
        originalMinutes: windDownMinutes,
        allocatedMinutes: windDownMinutes,
        isShortened: false,
        startOffsetMin: cursor,
        endOffsetMin: cursor + windDownMinutes,
        crossesMidnightStart: cursor >= 1440,
        crossesMidnightEnd: cursor + windDownMinutes >= 1440,
      });
    }

    entries.push({
      id: 'milestone-bedtime',
      title: '最晚睡覺時間',
      kind: 'bedtime',
      originalMinutes: 0,
      allocatedMinutes: 0,
      isShortened: false,
      startOffsetMin: bedtimeMinutes,
      endOffsetMin: bedtimeMinutes,
      crossesMidnightStart: bedtimeMinutes >= 1440,
      crossesMidnightEnd: bedtimeMinutes >= 1440,
    });

    return {
      mode: 'normal',
      calculatedAtLabel: nowFormatted,
      nowMinutes,
      bedtimeMinutes,
      suggestedStartMinutes,
      totalOriginalMinutes,
      availableMinutes,
      shortageMinutes: 0,
      spareBufferMinutes: Math.max(0, availableMinutes - totalOriginalMinutes),
      entries,
      deferredItems: [],
    };
  }

  // Remaining-time mode: schedule strictly between nowMinutes and bedtimeMinutes
  const usableTotal = Math.max(0, availableMinutes);
  const shortageMinutes = totalOriginalMinutes - usableTotal;
  const deferredItems: DeferredItem[] = [];

  // Preserve dinner, shower, and wind-down buffers first
  const routineDefs: Array<{ id: string; title: string; kind: PlanItemKind | 'winddown'; original: number }> = [
    ...activeItems
      .filter((item) => item.kind !== 'todo')
      .map((item) => ({
        id: item.id,
        title: item.title,
        kind: item.kind,
        original: item.minutes,
      })),
  ];
  if (windDownMinutes > 0) {
    routineDefs.push({
      id: 'routine-winddown',
      title: '睡前放鬆',
      kind: 'winddown',
      original: windDownMinutes,
    });
  }

  const routineAllocatedMap = allocateRoutineMinutes(routineDefs, usableTotal);
  const totalRoutineAllocated = Array.from(routineAllocatedMap.values()).reduce(
    (sum, m) => sum + m,
    0
  );
  let remainingForTodos = Math.max(0, usableTotal - totalRoutineAllocated);

  // Track routine deferrals (only happens when usableTotal is extremely small)
  for (const r of routineDefs) {
    const alloc = routineAllocatedMap.get(r.id) ?? 0;
    if (alloc <= 0) {
      deferredItems.push({
        id: r.id,
        title: r.title,
        kind: r.kind,
        originalMinutes: r.original,
        reason:
          usableTotal <= 0
            ? '目前已超過設定的最晚睡覺時間，建議盡早休息。'
            : '剩餘時間極短，建議依自身狀況彈性簡化或直接準備休息。',
      });
    }
  }

  // Prioritize todos: high -> medium -> low (preserve manual order inside same priority)
  const sortedTodos = items
    .filter((item) => item.kind === 'todo' && item.minutes > 0)
    .map((item, orderIndex) => ({ item, orderIndex }))
    .sort((a, b) => {
      const pDiff = PRIORITY_ORDER[a.item.priority] - PRIORITY_ORDER[b.item.priority];
      if (pDiff !== 0) {
        return pDiff;
      }
      return a.orderIndex - b.orderIndex;
    });

  const todoAllocatedMap = new Map<string, number>();

  for (const { item } of sortedTodos) {
    if (remainingForTodos >= item.minutes) {
      todoAllocatedMap.set(item.id, item.minutes);
      remainingForTodos -= item.minutes;
      continue;
    }

    const minViableMinutes = Math.min(item.minutes, 10);
    if (remainingForTodos >= minViableMinutes) {
      todoAllocatedMap.set(item.id, remainingForTodos);
      remainingForTodos = 0;
      continue;
    }

    deferredItems.push({
      id: item.id,
      title: item.title,
      kind: 'todo',
      priority: item.priority,
      originalMinutes: item.minutes,
      reason:
        usableTotal <= 0
          ? '目前已超過設定的最晚睡覺時間，建議延後至明天。'
          : totalRoutineAllocated >= usableTotal
            ? '剩餘時間優先保留給洗澡、用餐與睡前緩衝，建議延後至明天。'
            : '高優先事項已佔用剩餘時間，此任務建議延後至明天處理。',
    });
  }

  // Build chronological timeline starting strictly at nowMinutes, never exceeding bedtimeMinutes
  const scheduledBody: Array<{
    id: string;
    title: string;
    kind: PlanItemKind;
    priority?: Priority;
    originalMinutes: number;
    allocatedMinutes: number;
  }> = [];

  for (const item of activeItems) {
    if (item.kind !== 'todo') {
      const alloc = routineAllocatedMap.get(item.id) ?? 0;
      if (alloc > 0) {
        scheduledBody.push({
          id: item.id,
          title: item.title,
          kind: item.kind,
          originalMinutes: item.minutes,
          allocatedMinutes: alloc,
        });
      }
    } else {
      const alloc = todoAllocatedMap.get(item.id) ?? 0;
      if (alloc > 0) {
        scheduledBody.push({
          id: item.id,
          title: item.title,
          kind: 'todo',
          priority: item.priority,
          originalMinutes: item.minutes,
          allocatedMinutes: alloc,
        });
      }
    }
  }

  // Sort scheduled todos in remaining-time mode so higher priority appears clearly before lower priority
  // while keeping routines (dinner/shower) in their natural relative slot
  const scheduledTodosSorted = scheduledBody
    .filter((entry) => entry.kind === 'todo')
    .sort((a, b) => {
      const pa = a.priority ? PRIORITY_ORDER[a.priority] : 1;
      const pb = b.priority ? PRIORITY_ORDER[b.priority] : 1;
      return pa - pb;
    });
  let todoCursorIdx = 0;
  const orderedScheduled = scheduledBody.map((entry) =>
    entry.kind === 'todo' ? scheduledTodosSorted[todoCursorIdx++] : entry
  );

  const entries: TimelineEntry[] = [];
  let cursor = nowMinutes;

  for (const item of orderedScheduled) {
    const startOffsetMin = cursor;
    const endOffsetMin = cursor + item.allocatedMinutes;
    entries.push({
      id: item.id,
      title: item.title,
      kind: item.kind,
      priority: item.priority,
      originalMinutes: item.originalMinutes,
      allocatedMinutes: item.allocatedMinutes,
      isShortened: item.allocatedMinutes < item.originalMinutes,
      startOffsetMin,
      endOffsetMin,
      crossesMidnightStart: startOffsetMin >= 1440,
      crossesMidnightEnd: endOffsetMin >= 1440,
    });
    cursor = endOffsetMin;
  }

  // Reserve unused spare minutes right before wind-down so wind-down ends neatly at bedtime
  const spareBufferMinutes = remainingForTodos;
  const windAlloc = windDownMinutes > 0 ? (routineAllocatedMap.get('routine-winddown') ?? 0) : 0;
  if (windAlloc > 0) {
    const windStart = Math.max(cursor, bedtimeMinutes - windAlloc);
    const windEnd = windStart + windAlloc;
    entries.push({
      id: 'routine-winddown',
      title: '睡前放鬆',
      kind: 'winddown',
      originalMinutes: windDownMinutes,
      allocatedMinutes: windAlloc,
      isShortened: windAlloc < windDownMinutes,
      startOffsetMin: windStart,
      endOffsetMin: windEnd,
      crossesMidnightStart: windStart >= 1440,
      crossesMidnightEnd: windEnd >= 1440,
    });
  }

  entries.push({
    id: 'milestone-bedtime',
    title: '最晚睡覺時間',
    kind: 'bedtime',
    originalMinutes: 0,
    allocatedMinutes: 0,
    isShortened: false,
    startOffsetMin: bedtimeMinutes,
    endOffsetMin: bedtimeMinutes,
    crossesMidnightStart: bedtimeMinutes >= 1440,
    crossesMidnightEnd: bedtimeMinutes >= 1440,
  });

  return {
    mode: 'remaining',
    calculatedAtLabel: nowFormatted,
    nowMinutes,
    bedtimeMinutes,
    suggestedStartMinutes: nowMinutes,
    totalOriginalMinutes,
    availableMinutes,
    shortageMinutes,
    spareBufferMinutes,
    entries,
    deferredItems,
  };
}

function getKindLabel(kind: TimelineEntry['kind']): string {
  switch (kind) {
    case 'dinner':
      return '固定行程';
    case 'shower':
      return '固定行程';
    case 'winddown':
      return '睡前儀式';
    case 'bedtime':
      return '目標就寢';
    case 'todo':
      return '待辦事項';
  }
}

function getItemIcon(kind: TimelineEntry['kind']) {
  switch (kind) {
    case 'dinner':
      return <Utensils className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />;
    case 'shower':
      return <Bath className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />;
    case 'winddown':
      return <Moon className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />;
    case 'bedtime':
      return <BedDouble className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />;
    case 'todo':
      return <ListTodo className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />;
  }
}

interface SleepTimelineViewProps {
  onBack: () => void;
  hideHeader?: boolean;
}

export function SleepTimelineView({ onBack, hideHeader = false }: SleepTimelineViewProps) {
  const [initial] = useState<StoredPlannerState>(loadInitialState);
  const [initialPlanState] = useState(loadInitialPlan);
  const [bedtime, setBedtime] = useState(initial.bedtime);
  const [windDownMinutes, setWindDownMinutes] = useState(initial.windDownMinutes);
  const [windDownDraft, setWindDownDraft] = useState(String(initial.windDownMinutes));
  const [windDownNotice, setWindDownNotice] = useState<string | null>(null);
  const [items, setItems] = useState<PlanItem[]>(initial.items);

  // Add todo form
  const [newTitle, setNewTitle] = useState('');
  const [newMinutes, setNewMinutes] = useState('30');
  const [newPriority, setNewPriority] = useState<Priority>('medium');
  const [formNotice, setFormNotice] = useState<string | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMinutes, setEditMinutes] = useState('');
  const [editPriority, setEditPriority] = useState<Priority>('medium');

  // Calculated timeline state (restored for today only)
  const [plan, setPlan] = useState<ComputedPlan | null>(initialPlanState.plan);
  const [isDirty, setIsDirty] = useState(initialPlanState.isDirty);

  // Keep live device local clock synced every 30 seconds
  const [nowMinutesTick, setNowMinutesTick] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const d = new Date();
      setNowMinutesTick(d.getHours() * 60 + d.getMinutes());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const payload: StoredPlannerState = { bedtime, windDownMinutes, items };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
  }, [bedtime, windDownMinutes, items]);

  useEffect(() => {
    try {
      if (!plan) {
        window.localStorage.removeItem(PLAN_STORAGE_KEY);
        return;
      }
      const payload: StoredPlanPayload = {
        dateKey: getLocalDateKey(),
        plan,
        isDirty,
      };
      window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
  }, [plan, isDirty]);

  const markDirty = () => {
    if (plan) {
      setIsDirty(true);
    }
  };

  const commitWindDownDraft = (): number | null => {
    const trimmed = windDownDraft.trim();
    if (!trimmed) {
      setWindDownNotice('睡前緩衝時間請填寫 0 到 180 分鐘（填 0 代表不安排緩衝）。');
      return null;
    }
    const nextVal = Number(trimmed);
    if (!Number.isFinite(nextVal) || nextVal < 0 || nextVal > 180) {
      setWindDownNotice('睡前緩衝時間請填寫 0 到 180 分鐘之間的數字。');
      return null;
    }
    const rounded = Math.round(nextVal);
    if (rounded !== windDownMinutes) {
      setWindDownMinutes(rounded);
      markDirty();
    }
    setWindDownDraft(String(rounded));
    setWindDownNotice(null);
    return rounded;
  };

  const handleCalculate = () => {
    const validWindDown = commitWindDownDraft();
    if (validWindDown === null) {
      return;
    }
    const nextPlan = computeSchedule(bedtime, validWindDown, items);
    setPlan(nextPlan);
    setIsDirty(false);
    setFormNotice(null);
  };

  const handleAddTodo = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) {
      setFormNotice('請先輸入待辦事項名稱喔。');
      return;
    }
    const parsedMin = Number(newMinutes);
    if (!Number.isFinite(parsedMin) || parsedMin < 5 || parsedMin > 360) {
      setFormNotice('預估時間請填寫 5 到 360 分鐘之間的數字。');
      return;
    }

    const nextItem: PlanItem = {
      id: createTodoId(),
      kind: 'todo',
      title: trimmed,
      minutes: Math.round(parsedMin),
      priority: newPriority,
    };
    setItems((prev) => [...prev, nextItem]);
    setNewTitle('');
    setNewMinutes('30');
    setNewPriority('medium');
    setFormNotice(null);
    markDirty();
  };

  const startEdit = (item: PlanItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditMinutes(String(item.minutes));
    setEditPriority(item.priority);
    setFormNotice(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditMinutes('');
    setEditPriority('medium');
  };

  const saveEdit = (id: string, kind: PlanItemKind) => {
    const trimmed = editTitle.trim();
    const parsedMin = Number(editMinutes);
    if (kind === 'todo' && !trimmed) {
      setFormNotice('待辦事項名稱不可為空白。');
      return;
    }
    const minAllowed = kind === 'todo' ? 5 : 0;
    if (!Number.isFinite(parsedMin) || parsedMin < minAllowed || parsedMin > 360) {
      setFormNotice(
        kind === 'todo'
          ? '預估時間請填寫 5 到 360 分鐘之間的數字。'
          : '固定事項時間請填寫 0 到 360 分鐘之間的數字（填 0 代表今晚略過）。'
      );
      return;
    }

    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              title: kind === 'todo' ? trimmed : item.title,
              minutes: Math.round(parsedMin),
              priority: kind === 'todo' ? editPriority : item.priority,
            }
          : item
      )
    );
    cancelEdit();
    setFormNotice(null);
    markDirty();
  };

  const handleDelete = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      cancelEdit();
    }
    markDirty();
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) {
      return;
    }
    setItems((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      return next;
    });
    markDirty();
  };

  const totalPlannedMinutes =
    items.reduce((sum, item) => sum + item.minutes, 0) + windDownMinutes;

  const rawPreviewBedtime = parseTimeToMinutes(bedtime);
  const previewBedtimeOffset =
    rawPreviewBedtime < 360 && nowMinutesTick >= 360
      ? rawPreviewBedtime + 1440
      : rawPreviewBedtime;
  const previewAvailableMinutes = previewBedtimeOffset - nowMinutesTick;

  const formatTimeBadge = (offsetMin: number) => {
    const formatted = formatOffsetTime(offsetMin);
    if (formatted.isNextDay) {
      return `隔日 ${formatted.label}`;
    }
    if (formatted.isPrevDay) {
      return `前一日 ${formatted.label}`;
    }
    return formatted.label;
  };

  return (
    <div className="animate-page-enter flex flex-1 flex-col gap-6 sm:gap-8">
      {/* Header row with Back button */}
      {!hideHeader && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-2xl bg-[var(--color-surface)] px-4 py-2 text-[0.95rem] font-semibold text-[var(--color-ink)] card-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-soft)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--color-sage)]" strokeWidth={2.4} aria-hidden="true" />
            <span>返回首頁</span>
          </button>

          <div className="sm:text-right">
            <h1 className="text-[1.6rem] sm:text-[1.85rem] font-bold leading-tight tracking-[-0.015em] text-[var(--color-ink)]">
              我的生活管理
            </h1>
            <p className="mt-0.5 text-[0.92rem] text-[var(--color-ink-muted)]">
              設定最晚睡覺時間，倒推出今晚剛剛好的行程節奏
            </p>
          </div>
        </div>
      )}

      {/* Main 2-column responsive layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.06fr_0.94fr] lg:gap-8">
        {/* Left column: Settings & Ordered Task List */}
        <div className="flex flex-col gap-6">
          {/* Card 1: Bedtime & Wind-down settings */}
          <section
            aria-label="設定睡眠時間"
            className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-7 card-soft-shadow"
          >
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-eucalyptus-soft)] text-[var(--color-eucalyptus-ink)]"
                aria-hidden="true"
              >
                <Moon className="h-5.5 w-5.5" strokeWidth={2} />
              </div>
              <div>
                <h2 className="text-[1.25rem] font-bold text-[var(--color-ink)]">
                  睡眠倒推設定
                </h2>
                <p className="text-[0.86rem] text-[var(--color-ink-muted)]">
                  若設定凌晨時段（00:00–05:59），系統會自動算成今晚過後
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="bedtime-input"
                  className="text-[0.92rem] font-semibold text-[var(--color-ink)]"
                >
                  最晚睡覺時間
                </label>
                <input
                  id="bedtime-input"
                  type="time"
                  value={bedtime}
                  onChange={(event) => {
                    if (event.target.value) {
                      setBedtime(event.target.value);
                      markDirty();
                    }
                  }}
                  className="min-h-[48px] w-full rounded-2xl bg-[var(--color-cream)] px-4 text-[1.05rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
                />
              </div>

              <div className="flex flex-col gap-2">
                <label
                  htmlFor="winddown-input"
                  className="text-[0.92rem] font-semibold text-[var(--color-ink)]"
                >
                  睡前緩衝時間（分鐘）
                </label>
                <input
                  id="winddown-input"
                  type="number"
                  min={0}
                  max={180}
                  step={5}
                  value={windDownDraft}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setWindDownDraft(raw);
                    if (windDownNotice) {
                      setWindDownNotice(null);
                    }
                    const nextVal = Number(raw);
                    if (raw.trim() !== '' && Number.isFinite(nextVal) && nextVal >= 0 && nextVal <= 180) {
                      const rounded = Math.round(nextVal);
                      if (rounded !== windDownMinutes) {
                        setWindDownMinutes(rounded);
                        markDirty();
                      }
                    }
                  }}
                  onBlur={commitWindDownDraft}
                  className="min-h-[48px] w-full rounded-2xl bg-[var(--color-cream)] px-4 text-[1.02rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
                />
                {windDownNotice && (
                  <p role="status" className="text-[0.8rem] font-medium text-[#9e473e]">
                    {windDownNotice}
                  </p>
                )}
              </div>
            </div>

            {/* Live device time vs bedtime vs remaining available preview */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 rounded-2xl bg-[var(--color-cream)] px-2.5 sm:px-3.5 py-3 text-center">
              <div className="min-w-0">
                <p className="text-[0.74rem] sm:text-[0.76rem] text-[var(--color-ink-muted)]">現在時間</p>
                <p className="mt-0.5 text-[0.94rem] sm:text-[0.98rem] font-bold leading-tight tabular-nums text-[var(--color-ink)]">
                  {formatOffsetTime(nowMinutesTick).label}
                </p>
              </div>
              <div className="min-w-0 border-x border-[rgba(89,118,85,0.12)] px-1">
                <p className="text-[0.74rem] sm:text-[0.76rem] text-[var(--color-ink-muted)]">剩餘可用</p>
                <p
                  className={`mt-0.5 text-[0.86rem] sm:text-[0.95rem] font-bold leading-tight tabular-nums ${
                    previewAvailableMinutes < totalPlannedMinutes
                      ? 'text-[#8c5a18]'
                      : 'text-[var(--color-sage)]'
                  }`}
                >
                  {previewAvailableMinutes <= 0
                    ? '已超過'
                    : formatDuration(previewAvailableMinutes)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[0.74rem] sm:text-[0.76rem] text-[var(--color-ink-muted)]">總預估時間</p>
                <p className="mt-0.5 text-[0.86rem] sm:text-[0.95rem] font-bold leading-tight tabular-nums text-[var(--color-ink)]">
                  {formatDuration(totalPlannedMinutes)}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between border-t border-[rgba(89,118,85,0.1)]">
              <p className="text-[0.86rem] text-[var(--color-ink-muted)]">
                {previewAvailableMinutes < totalPlannedMinutes
                  ? '目前剩餘時間不足，按下按鈕將自動啟動剩餘時間模式'
                  : '時間充足，將依最晚睡覺時間倒推建議開始時間'}
              </p>

              <button
                type="button"
                onClick={handleCalculate}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-[var(--color-sage)] px-7 py-2.5 text-[0.98rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-hover)] active:scale-[0.98] active:bg-[var(--color-sage-active)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-sage)] cursor-pointer"
              >
                {plan ? (
                  <>
                    <RotateCw className="h-4 w-4" strokeWidth={2.3} aria-hidden="true" />
                    <span>重新安排時間</span>
                  </>
                ) : (
                  <>
                    <Clock className="h-4.5 w-4.5" strokeWidth={2.2} aria-hidden="true" />
                    <span>幫我安排時間</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Card 2: Add todo & reorderable schedule list */}
          <section
            aria-label="今晚事項與順序"
            className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-7 card-soft-shadow"
          >
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-[1.25rem] font-bold text-[var(--color-ink)]">
                今晚待辦與固定事項
              </h2>
              <span className="text-[0.86rem] font-medium text-[var(--color-ink-muted)] tabular-nums whitespace-nowrap shrink-0">
                共 {items.length} 項
              </span>
            </div>

            {/* Add new todo form with priority selector */}
            <form onSubmit={handleAddTodo} className="flex flex-col gap-3">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <label htmlFor="todo-title-input" className="sr-only">
                  新增待辦事項名稱
                </label>
                <input
                  id="todo-title-input"
                  type="text"
                  value={newTitle}
                  onChange={(event) => {
                    setNewTitle(event.target.value);
                    if (formNotice) {
                      setFormNotice(null);
                    }
                  }}
                  placeholder="輸入待辦事項，例如：背英文單字"
                  maxLength={30}
                  className="min-h-[46px] min-w-0 flex-1 rounded-2xl bg-[var(--color-cream)] px-4 text-[0.95rem] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/75 border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
                />
                <div className="flex gap-2">
                  <label htmlFor="todo-minutes-input" className="sr-only">
                    預估分鐘數
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="todo-minutes-input"
                      type="number"
                      min={5}
                      max={360}
                      step={5}
                      value={newMinutes}
                      onChange={(event) => setNewMinutes(event.target.value)}
                      className="min-h-[46px] w-[92px] rounded-2xl bg-[var(--color-cream)] pl-3.5 pr-9 text-[0.95rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage-muted)]/80 focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
                    />
                    <span className="pointer-events-none absolute right-3 text-[0.82rem] text-[var(--color-ink-muted)]">
                      分
                    </span>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[46px] flex-1 sm:flex-none items-center justify-center gap-1 rounded-2xl bg-[var(--color-sage)] px-4.5 text-[0.94rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-colors hover:bg-[var(--color-sage-hover)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                    <span>新增</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-[0.86rem] font-medium text-[var(--color-ink-muted)]">
                  優先順序
                </span>
                <div
                  role="radiogroup"
                  aria-label="新待辦優先順序"
                  className="inline-grid grid-cols-3 gap-1 rounded-xl bg-[var(--color-cream-soft)] p-1"
                >
                  {(['high', 'medium', 'low'] as Priority[]).map((p) => {
                    const active = newPriority === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setNewPriority(p)}
                        className={`min-h-[36px] min-w-[48px] rounded-lg px-3 text-[0.84rem] font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--color-surface)] text-[var(--color-sage)] shadow-[0_1px_4px_rgba(72,96,68,0.16)]'
                            : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                        }`}
                      >
                        {PRIORITY_LABEL[p]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>

            {formNotice && (
              <p role="status" className="text-[0.86rem] font-medium text-[#9e473e]">
                {formNotice}
              </p>
            )}

            <p className="text-[0.84rem] text-[var(--color-ink-muted)]">
              可用上下箭頭調整順序；時間不足時會優先保留高優先待辦，晚餐與洗澡填 0 分鐘代表今晚略過。
            </p>

            {/* Unified reorderable list */}
            <ul className="divide-y divide-[rgba(89,118,85,0.1)]" aria-label="任務先後順序列表">
              {items.map((item, index) => {
                const isEditing = editingId === item.id;
                return (
                  <li key={item.id} className="py-3">
                    {isEditing ? (
                      <div className="flex flex-col gap-2.5">
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                          {item.kind === 'todo' ? (
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(event) => setEditTitle(event.target.value)}
                              maxLength={30}
                              aria-label="修改事項名稱"
                              className="min-h-[44px] min-w-0 flex-1 rounded-xl bg-[var(--color-cream)] px-3.5 text-[0.94rem] text-[var(--color-ink)] border border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20"
                            />
                          ) : (
                            <span className="flex-1 text-[0.98rem] font-semibold text-[var(--color-ink)]">
                              {item.title}
                            </span>
                          )}
                          <div className="flex items-center gap-2">
                            <div className="relative flex items-center">
                              <input
                                type="number"
                                min={item.kind === 'todo' ? 5 : 0}
                                max={360}
                                step={5}
                                value={editMinutes}
                                onChange={(event) => setEditMinutes(event.target.value)}
                                aria-label="修改預估分鐘數"
                                className="min-h-[44px] w-[86px] rounded-xl bg-[var(--color-cream)] pl-3 pr-8 text-[0.92rem] font-semibold tabular-nums text-[var(--color-ink)] border border-[var(--color-sage)] focus:outline-none"
                              />
                              <span className="pointer-events-none absolute right-2.5 text-[0.8rem] text-[var(--color-ink-muted)]">
                                分
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => saveEdit(item.id, item.kind)}
                              aria-label="儲存修改"
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[var(--color-sage)] text-white hover:bg-[var(--color-sage-hover)] cursor-pointer"
                            >
                              <Check className="h-4.5 w-4.5" strokeWidth={2.4} />
                            </button>
                            <button
                              type="button"
                              onClick={cancelEdit}
                              aria-label="取消修改"
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[var(--color-cream-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                            >
                              <X className="h-4.5 w-4.5" strokeWidth={2.2} />
                            </button>
                          </div>
                        </div>

                        {item.kind === 'todo' && (
                          <div className="flex items-center gap-2.5">
                            <span className="text-[0.82rem] text-[var(--color-ink-muted)]">
                              優先順序
                            </span>
                            <div
                              role="radiogroup"
                              aria-label="修改優先順序"
                              className="inline-grid grid-cols-3 gap-1 rounded-xl bg-[var(--color-cream-soft)] p-1"
                            >
                              {(['high', 'medium', 'low'] as Priority[]).map((p) => (
                                <button
                                  key={p}
                                  type="button"
                                  role="radio"
                                  aria-checked={editPriority === p}
                                  onClick={() => setEditPriority(p)}
                                  className={`min-h-[34px] min-w-[44px] rounded-lg px-2.5 text-[0.82rem] font-semibold cursor-pointer ${
                                    editPriority === p
                                      ? 'bg-[var(--color-surface)] text-[var(--color-sage)] shadow-[0_1px_4px_rgba(72,96,68,0.16)]'
                                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                                  }`}
                                >
                                  {PRIORITY_LABEL[p]}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              item.kind === 'todo'
                                ? 'bg-[var(--color-sage-soft)] text-[var(--color-sage)]'
                                : 'bg-[var(--color-eucalyptus-soft)] text-[var(--color-eucalyptus-ink)]'
                            }`}
                          >
                            {getItemIcon(item.kind)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`break-words sm:truncate text-[0.98rem] font-semibold ${
                                item.minutes === 0
                                  ? 'text-[var(--color-ink-muted)] line-through'
                                  : 'text-[var(--color-ink)]'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="text-[0.84rem] text-[var(--color-ink-muted)] tabular-nums">
                              {item.kind === 'todo'
                                ? `待辦 · 優先：${PRIORITY_LABEL[item.priority]} · ${item.minutes} 分鐘`
                                : item.minutes === 0
                                  ? '固定 · 今晚略過'
                                  : `固定 · ${item.minutes} 分鐘`}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center justify-end gap-0.5 pl-12 sm:pl-0">
                          <button
                            type="button"
                            onClick={() => handleMove(index, -1)}
                            disabled={index === 0}
                            aria-label={`將 ${item.title} 上移`}
                            className="inline-flex min-h-[42px] min-w-[40px] sm:min-h-[44px] sm:min-w-[38px] items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sage-soft)] hover:text-[var(--color-sage)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <ArrowUp className="h-4 w-4" strokeWidth={2.3} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(index, 1)}
                            disabled={index === items.length - 1}
                            aria-label={`將 ${item.title} 下移`}
                            className="inline-flex min-h-[42px] min-w-[40px] sm:min-h-[44px] sm:min-w-[38px] items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sage-soft)] hover:text-[var(--color-sage)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <ArrowDown className="h-4 w-4" strokeWidth={2.3} />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            aria-label={`修改 ${item.title}`}
                            className="inline-flex min-h-[42px] min-w-[40px] sm:min-h-[44px] sm:min-w-[38px] items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sage-soft)] hover:text-[var(--color-sage)] cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={2} />
                          </button>
                          {item.kind === 'todo' && (
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              aria-label={`刪除 ${item.title}`}
                              className="inline-flex min-h-[42px] min-w-[40px] sm:min-h-[44px] sm:min-w-[38px] items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors hover:bg-[#f7ebe8] hover:text-[#9e473e] cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={2} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}

              {/* Anchored wind-down preview row */}
              <li className="flex items-center justify-between gap-2 py-3 opacity-90">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-cream-soft)] text-[var(--color-eucalyptus-ink)]">
                    <Moon className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[0.98rem] font-semibold text-[var(--color-ink)]">
                      睡前放鬆
                    </p>
                    <p className="text-[0.84rem] text-[var(--color-ink-muted)] tabular-nums">
                      固定排在睡前 · {windDownMinutes} 分鐘
                    </p>
                  </div>
                </div>
                <span className="pr-2 text-[0.82rem] font-medium text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
                  最後一步
                </span>
              </li>
            </ul>
          </section>
        </div>

        {/* Right column: Computed Sleep Backward Timeline */}
        <section
          aria-label="睡眠倒推時間軸"
          className="flex flex-col gap-5 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-7 card-soft-shadow lg:sticky lg:top-24"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[1.25rem] font-bold text-[var(--color-ink)]">
              建議時間軸
            </h2>
            {plan && (
              <span className="text-[0.84rem] text-[var(--color-ink-muted)] tabular-nums whitespace-nowrap shrink-0">
                計算於 {plan.calculatedAtLabel}
              </span>
            )}
          </div>

          {!plan ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--color-cream)] px-6 py-14 text-center">
              <div
                className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-sage-soft)] text-[var(--color-sage)]"
                aria-hidden="true"
              >
                <Clock className="h-7 w-7" strokeWidth={2} />
              </div>
              <p className="text-[1rem] font-semibold text-[var(--color-ink)]">
                準備好規劃今晚的時間了嗎？
              </p>
              <p className="mt-1.5 max-w-xs text-[0.9rem] leading-relaxed text-[var(--color-ink-muted)]">
                確認最晚睡覺時間與任務順序後，按下「幫我安排時間」，系統就會為你倒推出建議開始時間。
              </p>
            </div>
          ) : (
            <div className="animate-page-enter flex flex-col gap-5">
              {isDirty && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--color-sage-soft)] px-4 py-3 text-[0.88rem] text-[var(--color-ink)]">
                  <span>設定已變更，點擊重新安排以更新時間軸。</span>
                  <button
                    type="button"
                    onClick={handleCalculate}
                    className="font-semibold text-[var(--color-sage)] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    重新安排時間
                  </button>
                </div>
              )}

              {/* Mode status line (unboxed clean typography) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.86rem]">
                <span
                  className={`font-semibold ${
                    plan.mode === 'remaining' ? 'text-[#8c5a18]' : 'text-[var(--color-sage)]'
                  }`}
                >
                  {plan.mode === 'remaining'
                    ? '剩餘時間模式（已依優先順序重新分配）'
                    : '正常倒推模式（時間充足）'}
                </span>
                {plan.mode === 'normal' && plan.spareBufferMinutes > 0 && (
                  <span className="text-[var(--color-ink-muted)] tabular-nums">
                    緩衝空間 {formatDuration(plan.spareBufferMinutes)}
                  </span>
                )}
              </div>

              {/* Shortage alert in remaining-time mode */}
              {plan.mode === 'remaining' && (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-2xl bg-[#fbf2df] px-4.5 py-4 text-[#6b4d1a]"
                >
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
                  <div className="flex flex-col gap-1 text-[0.9rem] leading-relaxed">
                    <p className="font-bold">
                      {plan.availableMinutes <= 0
                        ? '已超過最晚睡覺時間，無法安排今晚行程'
                        : `剩餘時間不足（缺口 ${formatDuration(plan.shortageMinutes)}），已啟動剩餘時間模式`}
                    </p>
                    <p>
                      {plan.availableMinutes <= 0
                        ? `現在是 ${plan.calculatedAtLabel}，已過設定的 ${formatTimeBadge(plan.bedtimeMinutes)}。所有未完成事項已列在下方「建議延後事項」，建議盡早休息。`
                        : `原預估總共需要 ${formatDuration(plan.totalOriginalMinutes)}，距離睡覺只剩 ${formatDuration(plan.availableMinutes)}。系統已改從現在時間排起、優先保留重要任務與生活緩衝，且絕不會超過最晚睡覺時間。`}
                    </p>
                  </div>
                </div>
              )}

              {/* Key summary metrics: Now / Bedtime / Remaining Available */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 rounded-2xl bg-[var(--color-cream)] p-3 sm:p-4 text-center">
                <div className="min-w-0">
                  <p className="text-[0.74rem] sm:text-[0.78rem] font-medium text-[var(--color-ink-muted)]">
                    現在時間
                  </p>
                  <p className="mt-0.5 text-[1rem] sm:text-[1.2rem] font-bold leading-tight tabular-nums text-[var(--color-ink)]">
                    {plan.calculatedAtLabel}
                  </p>
                </div>
                <div className="min-w-0 border-x border-[rgba(89,118,85,0.12)] px-1">
                  <p className="text-[0.74rem] sm:text-[0.78rem] font-medium text-[var(--color-ink-muted)]">
                    剩餘可用時間
                  </p>
                  <p
                    className={`mt-0.5 text-[0.88rem] sm:text-[1.1rem] font-bold leading-tight tabular-nums ${
                      plan.mode === 'remaining' ? 'text-[#8c5a18]' : 'text-[var(--color-sage)]'
                    }`}
                  >
                    {plan.availableMinutes <= 0
                      ? '0 分鐘'
                      : formatDuration(plan.availableMinutes)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[0.74rem] sm:text-[0.78rem] font-medium text-[var(--color-ink-muted)]">
                    最晚睡覺時間
                  </p>
                  <p className="mt-0.5 text-[1rem] sm:text-[1.2rem] font-bold leading-tight tabular-nums text-[var(--color-ink)]">
                    {formatTimeBadge(plan.bedtimeMinutes)}
                  </p>
                </div>
              </div>

              {plan.mode === 'normal' && (
                <p className="text-[0.86rem] text-[var(--color-ink-muted)] tabular-nums">
                  建議開始時間：<span className="font-semibold text-[var(--color-sage)]">{formatTimeBadge(plan.suggestedStartMinutes)}</span>
                </p>
              )}

              {/* Vertical hairline timeline */}
              <ol className="relative flex flex-col" aria-label="安排時間軸明細">
                {plan.entries.map((entry, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === plan.entries.length - 1;
                  const startFormatted = formatTimeBadge(entry.startOffsetMin);
                  const endFormatted = formatTimeBadge(entry.endOffsetMin);

                  return (
                    <li key={entry.id} className="relative flex gap-4 pb-5 last:pb-0">
                      {/* Hairline connector */}
                      {!isLast && (
                        <span
                          className="absolute left-[15px] top-8 bottom-0 w-px bg-[var(--color-sage-muted)]"
                          aria-hidden="true"
                        />
                      )}

                      {/* Timeline node dot */}
                      <span
                        className={`relative z-10 mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          entry.kind === 'bedtime'
                            ? 'bg-[var(--color-sage)] text-white'
                            : entry.isShortened
                              ? 'bg-[#f4e2bc] text-[#7a5216]'
                              : isFirst
                                ? 'bg-[var(--color-sage-soft)] text-[var(--color-sage)] ring-2 ring-[var(--color-sage)]/30'
                                : 'bg-[var(--color-cream-soft)] text-[var(--color-eucalyptus-ink)]'
                        }`}
                        aria-hidden="true"
                      >
                        {getItemIcon(entry.kind)}
                      </span>

                      {/* Timeline entry content */}
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <span className="text-[0.95rem] font-bold tabular-nums text-[var(--color-ink)]">
                            {entry.kind === 'bedtime'
                              ? startFormatted
                              : `${startFormatted} – ${endFormatted}`}
                          </span>
                          <span className="text-[0.8rem] font-medium text-[var(--color-ink-muted)]">
                            {entry.kind === 'bedtime'
                              ? '時間軸終點'
                              : entry.priority
                                ? `${getKindLabel(entry.kind)} · 優先：${PRIORITY_LABEL[entry.priority]}`
                                : getKindLabel(entry.kind)}
                          </span>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <p
                            className={`text-[1rem] font-semibold ${
                              entry.kind === 'bedtime'
                                ? 'text-[var(--color-sage)]'
                                : 'text-[var(--color-ink)]'
                            }`}
                          >
                            {entry.title}
                          </p>
                          {isFirst && entry.kind !== 'bedtime' && (
                            <span className="text-[0.78rem] font-semibold text-[var(--color-sage)]">
                              {plan.mode === 'remaining' ? '立即開始' : '建議開始'}
                            </span>
                          )}
                        </div>

                        {entry.kind !== 'bedtime' && (
                          <p
                            className={`mt-0.5 text-[0.84rem] tabular-nums ${
                              entry.isShortened
                                ? 'font-medium text-[#8c5a18]'
                                : 'text-[var(--color-ink-muted)]'
                            }`}
                          >
                            {entry.isShortened
                              ? `原預估 ${entry.originalMinutes} 分鐘 → 建議縮短分配 ${entry.allocatedMinutes} 分鐘`
                              : `原預估 ${entry.originalMinutes} 分鐘 · 分配 ${entry.allocatedMinutes} 分鐘`}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {plan.mode === 'remaining' && plan.spareBufferMinutes > 0 && (
                <p className="text-[0.82rem] text-[var(--color-ink-muted)] tabular-nums">
                  睡前放鬆前保留了 {plan.spareBufferMinutes} 分鐘彈性緩衝。
                </p>
              )}

              {/* Deferred items section */}
              {plan.deferredItems.length > 0 && (
                <div className="rounded-2xl bg-[#f9efec] p-4.5">
                  <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[rgba(140,61,53,0.12)]">
                    <h3 className="text-[0.98rem] font-bold text-[#7c3730]">
                      建議延後事項
                    </h3>
                    <span className="text-[0.8rem] font-medium text-[#924a42] tabular-nums">
                      共 {plan.deferredItems.length} 項
                    </span>
                  </div>
                  <ul className="mt-2.5 divide-y divide-[rgba(140,61,53,0.08)]" aria-label="建議延後事項列表">
                    {plan.deferredItems.map((deferred) => (
                      <li key={deferred.id} className="py-2.5 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-[0.94rem] font-semibold text-[#6f302a]">
                            {deferred.title}
                          </span>
                          <span className="text-[0.8rem] font-medium text-[#8c4840] tabular-nums">
                            {deferred.priority ? `優先：${PRIORITY_LABEL[deferred.priority]} · ` : ''}
                            原預估 {deferred.originalMinutes} 分鐘 · 分配 0 分鐘
                          </span>
                        </div>
                        <p className="mt-1 text-[0.82rem] leading-relaxed text-[#8c4840]">
                          {deferred.reason}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Recalculate footer action */}
              <div className="pt-2 border-t border-[rgba(89,118,85,0.1)]">
                <button
                  type="button"
                  onClick={handleCalculate}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--color-sage)] px-4 py-2 text-[0.95rem] font-semibold text-white btn-soft-shadow transition-all hover:bg-[var(--color-sage-hover)] active:scale-[0.99] cursor-pointer"
                >
                  <RotateCw className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                  <span>重新安排時間</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
