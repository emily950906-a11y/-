import { ArrowLeft, Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AiLunchRecommender } from './AiLunchRecommender';
import { LunchWheel, getSliceStyle, type LunchItem } from './LunchWheel';

const STORAGE_KEY = 'lifemate_lunch_items_v1';

const DEFAULT_MEAL_NAMES = [
  '雞肉飯',
  '健康餐盒',
  '日式定食',
  '便利商店沙拉',
  '鍋燒意麵',
  '滷味',
];

function createId(): string {
  return `meal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createDefaultItems(): LunchItem[] {
  return DEFAULT_MEAL_NAMES.map((name, index) => ({
    id: `default-${index}-${name}`,
    name,
  }));
}

function loadInitialItems(): LunchItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultItems();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return createDefaultItems();
    }
    return parsed
      .filter(
        (entry): entry is LunchItem =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as LunchItem).id === 'string' &&
          typeof (entry as LunchItem).name === 'string' &&
          (entry as LunchItem).name.trim().length > 0
      )
      .map((entry) => ({
        id: entry.id,
        name: entry.name.trim(),
      }));
  } catch {
    return createDefaultItems();
  }
}

interface FoodPickerViewProps {
  onBack: () => void;
}

export function FoodPickerView({ onBack }: FoodPickerViewProps) {
  const [items, setItems] = useState<LunchItem[]>(loadInitialItems);
  const [inputValue, setInputValue] = useState('');
  const [notice, setNotice] = useState<{
    type: 'error' | 'info';
    text: string;
  } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [spinDurationMs, setSpinDurationMs] = useState(3200);
  const [winner, setWinner] = useState<LunchItem | null>(null);

  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, [items]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleAddMeal = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSpinning) {
      return;
    }

    const trimmed = inputValue.trim();
    if (!trimmed) {
      setNotice({ type: 'error', text: '請先輸入想新增的餐點名稱喔。' });
      inputRef.current?.focus();
      return;
    }

    if (items.some((item) => item.name === trimmed)) {
      setNotice({ type: 'info', text: `「${trimmed}」已經在口袋名單裡了。` });
      inputRef.current?.focus();
      return;
    }

    const newItem: LunchItem = {
      id: createId(),
      name: trimmed,
    };
    setItems((prev) => [...prev, newItem]);
    setInputValue('');
    setNotice(null);
  };

  const handleDeleteMeal = (id: string) => {
    if (isSpinning) {
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
    if (winner?.id === id) {
      setWinner(null);
    }
    setNotice(null);
  };

  const handleResetDefaults = () => {
    if (isSpinning) {
      return;
    }
    setItems(createDefaultItems());
    setWinner(null);
    setRotation(0);
    setNotice(null);
  };

  const handleSpin = () => {
    if (isSpinning) {
      return;
    }

    if (items.length === 0) {
      setWinner(null);
      setNotice({
        type: 'error',
        text: '目前口袋名單是空的，請先新增餐點再來抽選吧！',
      });
      inputRef.current?.focus();
      return;
    }

    setNotice(null);
    setWinner(null);

    const targetIndex = Math.floor(Math.random() * items.length);
    const chosenItem = items[targetIndex];
    const sliceAngle = 360 / items.length;
    const sliceMid = targetIndex * sliceAngle + sliceAngle / 2;
    // Slight natural offset within the slice so it never stops on a divider line
    const jitter =
      items.length > 1 ? (Math.random() - 0.5) * sliceAngle * 0.5 : 0;

    const targetAngleFromTop = (sliceMid + jitter + 360) % 360;
    const desiredMod = (360 - targetAngleFromTop) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (desiredMod - currentMod + 360) % 360;
    const extraTurns = 5 * 360;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReducedMotion ? 0 : 3200;

    setSpinDurationMs(duration);
    setIsSpinning(true);
    setRotation((prev) => prev + extraTurns + delta);

    timerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      setWinner(chosenItem);
      timerRef.current = null;
    }, duration + 40);
  };

  return (
    <div className="animate-page-enter flex flex-1 flex-col gap-6 sm:gap-8">
      {/* Page header with Back button */}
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
            今天吃什麼？
          </h1>
          <p className="mt-0.5 text-[0.92rem] text-[var(--color-ink-muted)]">
            編輯你的午餐口袋名單，交給轉盤來決定
          </p>
        </div>
      </div>

      {/* Main balanced layout: mobile stacked (wheel first), desktop 2 columns */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-8">
        {/* Feature 2: Random Lunch Wheel */}
        <section
          aria-label="食物隨機轉盤"
          className="flex flex-col items-center rounded-[28px] bg-[var(--color-surface)] px-6 py-8 sm:p-9 card-soft-shadow"
        >
          <LunchWheel
            items={items}
            rotation={rotation}
            isSpinning={isSpinning}
            spinDurationMs={spinDurationMs}
          />

          <div className="mt-8 flex w-full max-w-xs flex-col items-center gap-4">
            <button
              type="button"
              onClick={handleSpin}
              disabled={isSpinning}
              aria-busy={isSpinning}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--color-sage)] px-8 py-3 text-[1.05rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-hover)] active:scale-[0.98] active:bg-[var(--color-sage-active)] disabled:opacity-75 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-sage)] cursor-pointer"
            >
              {isSpinning ? (
                <>
                  <RotateCw className="h-4.5 w-4.5 animate-spin" strokeWidth={2.3} aria-hidden="true" />
                  <span>抽選中…</span>
                </>
              ) : (
                <span>幫我決定！</span>
              )}
            </button>

            <div className="min-h-[60px] w-full text-center flex items-center justify-center" aria-live="polite">
              {winner && !isSpinning ? (
                <p className="animate-page-enter text-[1.2rem] sm:text-[1.3rem] font-bold leading-relaxed text-[var(--color-ink)]">
                  今天就決定吃
                  <span className="mx-1.5 text-[var(--color-sage)] underline decoration-[var(--color-sage-muted)] decoration-4 underline-offset-4">
                    {winner.name}
                  </span>
                  ！
                </p>
              ) : notice && items.length === 0 ? (
                <p className="text-[0.94rem] font-medium text-[#9e473e]">
                  {notice.text}
                </p>
              ) : (
                <p className="text-[0.92rem] text-[var(--color-ink-muted)]">
                  {items.length === 0
                    ? '先在口袋名單新增餐點再轉動轉盤'
                    : isSpinning
                      ? '轉盤正在旋轉中，馬上揭曉答案'
                      : '按下「幫我決定！」抽出今天的午餐'}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Feature 1: My Lunch Pocket List */}
        <section
          aria-label="我的午餐口袋名單"
          className="flex flex-col rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-8 card-soft-shadow"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[1.3rem] font-bold text-[var(--color-ink)]">
              我的午餐口袋名單
            </h2>
            <span className="text-[0.88rem] font-medium text-[var(--color-ink-muted)] tabular-nums whitespace-nowrap shrink-0">
              共 {items.length} 項
            </span>
          </div>

          <form onSubmit={handleAddMeal} className="mt-5 flex gap-2.5">
            <label htmlFor="lunch-meal-input" className="sr-only">
              輸入餐點名稱
            </label>
            <input
              ref={inputRef}
              id="lunch-meal-input"
              type="text"
              value={inputValue}
              onChange={(event) => {
                setInputValue(event.target.value);
                if (notice) {
                  setNotice(null);
                }
              }}
              placeholder="輸入想吃的餐點名稱"
              maxLength={20}
              disabled={isSpinning}
              className="min-h-[48px] min-w-0 flex-1 rounded-2xl bg-[var(--color-cream)] px-4 text-[0.98rem] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/75 border border-[var(--color-sage-muted)]/80 transition-colors focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20 disabled:opacity-65"
            />
            <button
              type="submit"
              disabled={isSpinning}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl bg-[var(--color-sage)] px-5 text-[0.95rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-hover)] active:scale-[0.98] disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              <span>新增</span>
            </button>
          </form>

          {notice && items.length > 0 && (
            <p
              role="status"
              className={`mt-2.5 text-[0.88rem] font-medium ${
                notice.type === 'error' ? 'text-[#9e473e]' : 'text-[var(--color-ink-muted)]'
              }`}
            >
              {notice.text}
            </p>
          )}

          {items.length === 0 ? (
            <div className="mt-7 flex flex-col items-center rounded-2xl bg-[var(--color-cream)] px-5 py-9 text-center">
              <p className="text-[0.98rem] font-medium text-[var(--color-ink-muted)]">
                目前口袋名單是空的
              </p>
              <p className="mt-1 text-[0.88rem] text-[var(--color-ink-muted)]/85">
                輸入喜歡的餐點名稱，點擊「新增」就會出現在轉盤上。
              </p>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="mt-5 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-[0.9rem] font-semibold text-[var(--color-sage)] underline-offset-4 transition-colors hover:bg-[var(--color-sage-soft)] hover:underline cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                <span>恢復預設餐點</span>
              </button>
            </div>
          ) : (
            <ul className="mt-5 divide-y divide-[rgba(89,118,85,0.1)]" aria-label="餐點列表">
              {items.map((item, index) => {
                const sliceStyle = getSliceStyle(index, items.length);
                return (
                  <li
                    key={item.id}
                    className="flex min-h-[54px] items-center justify-between gap-3 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-[rgba(47,58,46,0.12)]"
                        style={{ backgroundColor: sliceStyle.fill }}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[1rem] font-medium text-[var(--color-ink)]">
                        {item.name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteMeal(item.id)}
                      disabled={isSpinning}
                      aria-label={`刪除 ${item.name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[#f7ebe8] hover:text-[#9e473e] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer"
                    >
                      <Trash2 className="h-[18px] w-[18px]" strokeWidth={2} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Feature 3: AI Smart Lunch Recommender */}
      <AiLunchRecommender />
    </div>
  );
}
