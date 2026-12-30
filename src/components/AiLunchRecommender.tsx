import { AlertCircle, AlertTriangle, ChefHat, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type BudgetOption = 'under_80' | 'under_100' | 'under_150';
type PortionOption = 'small' | 'medium' | 'large';
type HealthOption = 'light' | 'balanced' | 'high_protein';

interface OptionItem<T extends string> {
  value: T;
  label: string;
}

const BUDGET_OPTIONS: OptionItem<BudgetOption>[] = [
  { value: 'under_80', label: '80元以下' },
  { value: 'under_100', label: '100元以下' },
  { value: 'under_150', label: '150元以下' },
];

const PORTION_OPTIONS: OptionItem<PortionOption>[] = [
  { value: 'small', label: '少量' },
  { value: 'medium', label: '適中' },
  { value: 'large', label: '較多' },
];

const HEALTH_OPTIONS: OptionItem<HealthOption>[] = [
  { value: 'light', label: '清淡少油' },
  { value: 'balanced', label: '營養均衡' },
  { value: 'high_protein', label: '高蛋白' },
];

interface AiRecommendation {
  mealName: string;
  estimatedPrice: string;
  portionNote: string;
  healthFeature: string;
  reason: string;
}

interface ConflictInfo {
  message: string;
  suggestion: string;
}

interface ConditionFieldProps<T extends string> {
  id: string;
  label: string;
  options: OptionItem<T>[];
  selectedValue: T | null;
  onSelect: (next: T | null) => void;
  customValue: string;
  onCustomChange: (next: string) => void;
  placeholder: string;
  disabled: boolean;
}

function ConditionField<T extends string>({
  id,
  label,
  options,
  selectedValue,
  onSelect,
  customValue,
  onCustomChange,
  placeholder,
  disabled,
}: ConditionFieldProps<T>) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[0.94rem] font-semibold text-[var(--color-ink)]">
          {label}
        </label>
        {(selectedValue || customValue.trim()) && (
          <span className="text-[0.78rem] font-medium text-[var(--color-sage)] whitespace-nowrap shrink-0">
            已設定
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label={`${label}快速選項`}
        className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--color-cream-soft)] p-1"
      >
        {options.map((option) => {
          const isSelected = selectedValue === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              onClick={() => onSelect(isSelected ? null : option.value)}
              className={`min-h-[44px] min-w-0 rounded-xl px-1.5 sm:px-2 py-2 text-[0.82rem] sm:text-[0.86rem] font-semibold whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer ${
                isSelected
                  ? 'bg-[var(--color-surface)] text-[var(--color-sage)] shadow-[0_2px_8px_-2px_rgba(72,96,68,0.18)]'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <input
        id={id}
        type="text"
        value={customValue}
        onChange={(event) => onCustomChange(event.target.value)}
        placeholder={placeholder}
        maxLength={100}
        disabled={disabled}
        className="min-h-[44px] w-full rounded-xl bg-[var(--color-cream)] px-3.5 text-[0.9rem] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/75 border border-[var(--color-sage-muted)]/80 transition-colors focus:border-[var(--color-sage)] focus:outline-none focus:ring-2 focus:ring-[var(--color-sage)]/20 disabled:opacity-65"
      />
    </div>
  );
}

function summarizeCategory<T extends string>(
  options: OptionItem<T>[],
  preset: T | null,
  custom: string
): string | null {
  const presetLabel = preset
    ? (options.find((item) => item.value === preset)?.label ?? null)
    : null;
  const trimmedCustom = custom.trim();
  if (presetLabel && trimmedCustom) {
    return `${presetLabel}＋${trimmedCustom}`;
  }
  if (presetLabel) {
    return presetLabel;
  }
  if (trimmedCustom) {
    return trimmedCustom;
  }
  return null;
}

export function AiLunchRecommender() {
  const [budgetPreset, setBudgetPreset] = useState<BudgetOption | null>('under_100');
  const [budgetCustom, setBudgetCustom] = useState('');

  const [portionPreset, setPortionPreset] = useState<PortionOption | null>('medium');
  const [portionCustom, setPortionCustom] = useState('');

  const [healthPreset, setHealthPreset] = useState<HealthOption | null>('balanced');
  const [healthCustom, setHealthCustom] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictInfo, setConflictInfo] = useState<ConflictInfo | null>(null);
  const [recommendation, setRecommendation] = useState<AiRecommendation | null>(null);
  const [lastConditionSummary, setLastConditionSummary] = useState<string | null>(null);

  const historyRef = useRef<Record<string, string[]>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const timedOutRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const clearFeedback = () => {
    setErrorMessage(null);
    setConflictInfo(null);
  };

  const handleRecommend = async () => {
    if (isLoading) {
      return;
    }

    const trimmedBudget = budgetCustom.trim();
    const trimmedPortion = portionCustom.trim();
    const trimmedHealth = healthCustom.trim();

    const summaryParts = [
      summarizeCategory(BUDGET_OPTIONS, budgetPreset, trimmedBudget),
      summarizeCategory(PORTION_OPTIONS, portionPreset, trimmedPortion),
      summarizeCategory(HEALTH_OPTIONS, healthPreset, trimmedHealth),
    ].filter((part): part is string => Boolean(part));

    if (summaryParts.length === 0) {
      setRecommendation(null);
      setConflictInfo(null);
      setLastConditionSummary(null);
      setErrorMessage('請至少選擇一個快速選項或輸入一項需求，再按下「AI 幫我推薦」喔。');
      return;
    }

    const comboKey = JSON.stringify([
      budgetPreset ?? '',
      trimmedBudget,
      portionPreset ?? '',
      trimmedPortion,
      healthPreset ?? '',
      trimmedHealth,
    ]);
    const previousMeals = historyRef.current[comboKey] ?? [];

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    timedOutRef.current = false;
    const timeoutId = window.setTimeout(() => {
      timedOutRef.current = true;
      controller.abort();
    }, 90000);

    setIsLoading(true);
    clearFeedback();

    try {
      const response = await fetch('/api/lunch-recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          budgetPreset,
          budgetCustom: trimmedBudget,
          portionPreset,
          portionCustom: trimmedPortion,
          healthPreset,
          healthCustom: trimmedHealth,
          previousMeals,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('AI 推薦 API 尚未正確啟動，無法取得推薦結果。');
      }

      const data = (await response.json()) as {
        status?: 'recommended' | 'conflict';
        recommendation?: AiRecommendation;
        conflict?: ConflictInfo;
        error?: string;
      };

      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.error || 'AI 推薦暫時無法使用，請確認服務設定後再試一次。'
        );
      }

      if (data.status === 'conflict' && data.conflict) {
        setRecommendation(null);
        setLastConditionSummary(summaryParts.join(' · '));
        setConflictInfo(data.conflict);
        return;
      }

      if (!data.recommendation) {
        throw new Error(
          data.error || 'AI 推薦資料不完整，請稍後再試一次。'
        );
      }

      const nextMeal = data.recommendation;
      historyRef.current[comboKey] = [...previousMeals, nextMeal.mealName].slice(-15);

      setConflictInfo(null);
      setRecommendation(nextMeal);
      setLastConditionSummary(summaryParts.join(' · '));
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (!timedOutRef.current) {
          return;
        }
        setRecommendation(null);
        setConflictInfo(null);
        setLastConditionSummary(null);
        setErrorMessage('AI 回覆時間過長，連線已逾時，請稍後再試一次。');
        return;
      }
      setRecommendation(null);
      setConflictInfo(null);
      setLastConditionSummary(null);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '連線 AI 推薦服務時發生錯誤，請稍後再試。'
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  return (
    <section
      aria-label="AI 智慧午餐推薦"
      className="flex flex-col gap-6 rounded-[28px] bg-[var(--color-surface)] p-6 sm:p-8 card-soft-shadow"
    >
      <div className="flex items-start gap-4">
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-eucalyptus-soft)] text-[var(--color-eucalyptus-ink)]"
          aria-hidden="true"
        >
          <ChefHat className="h-6 w-6" strokeWidth={2} />
        </div>
        <div>
          <h2 className="text-[1.3rem] sm:text-[1.4rem] font-bold leading-snug text-[var(--color-ink)]">
            AI 智慧午餐推薦
          </h2>
          <p className="mt-1 text-[0.94rem] text-[var(--color-ink-muted)]">
            可點選快速選項、自由輸入需求，或兩者搭配使用；再點一次已選按鈕即可取消。
          </p>
        </div>
      </div>

      {/* Condition selectors + custom free-text inputs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-5">
        <ConditionField
          id="ai-budget-custom"
          label="預算"
          options={BUDGET_OPTIONS}
          selectedValue={budgetPreset}
          onSelect={(next) => {
            setBudgetPreset(next);
            clearFeedback();
          }}
          customValue={budgetCustom}
          onCustomChange={(next) => {
            setBudgetCustom(next);
            clearFeedback();
          }}
          placeholder="例如：120 元左右、不要超過 90 元"
          disabled={isLoading}
        />
        <ConditionField
          id="ai-portion-custom"
          label="份量"
          options={PORTION_OPTIONS}
          selectedValue={portionPreset}
          onSelect={(next) => {
            setPortionPreset(next);
            clearFeedback();
          }}
          customValue={portionCustom}
          onCustomChange={(next) => {
            setPortionCustom(next);
            clearFeedback();
          }}
          placeholder="例如：希望吃得有飽足感，但不要太多"
          disabled={isLoading}
        />
        <ConditionField
          id="ai-health-custom"
          label="健康需求"
          options={HEALTH_OPTIONS}
          selectedValue={healthPreset}
          onSelect={(next) => {
            setHealthPreset(next);
            clearFeedback();
          }}
          customValue={healthCustom}
          onCustomChange={(next) => {
            setHealthCustom(next);
            clearFeedback();
          }}
          placeholder="例如：多一點蔬菜、少油、不要太鹹、增加蛋白質"
          disabled={isLoading}
        />
      </div>

      {/* Action button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={handleRecommend}
          disabled={isLoading}
          aria-busy={isLoading}
          className="inline-flex min-h-[50px] w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-[var(--color-sage)] px-8 py-3 text-[1rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-all duration-150 hover:bg-[var(--color-sage-hover)] active:scale-[0.98] active:bg-[var(--color-sage-active)] disabled:opacity-75 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-sage)] cursor-pointer"
        >
          {isLoading ? (
            <>
              <RotateCw className="h-4.5 w-4.5 animate-spin" strokeWidth={2.3} aria-hidden="true" />
              <span>推薦思考中…</span>
            </>
          ) : (
            <span>AI 幫我推薦</span>
          )}
        </button>

        <p className="text-center sm:text-right text-[0.88rem] text-[var(--color-ink-muted)]">
          再次點擊會重新推薦不同的餐點
        </p>
      </div>

      {/* Result / Conflict / Loading / Error area */}
      <div aria-live="polite">
        {isLoading && (
          <div className="rounded-2xl bg-[var(--color-cream)] px-5 py-7 text-center">
            <p className="text-[0.96rem] font-medium text-[var(--color-ink-muted)]">
              正在整合你的條件並尋找合適的午餐靈感…
            </p>
          </div>
        )}

        {!isLoading && conflictInfo && (
          <div
            role="alert"
            className="animate-page-enter flex items-start gap-3 rounded-2xl bg-[#fbf2df] px-5 py-5 text-[#6b4d1a]"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
            <div className="flex flex-col gap-1.5 text-[0.95rem] leading-relaxed">
              <p className="font-bold">條件好像有點衝突，先提醒你一下</p>
              <p>{conflictInfo.message}</p>
              <p className="text-[0.9rem] text-[#7a5a23]">
                建議調整：{conflictInfo.suggestion}
              </p>
              {lastConditionSummary && (
                <p className="pt-1 text-[0.82rem] text-[#866832]">
                  目前條件：{lastConditionSummary}
                </p>
              )}
            </div>
          </div>
        )}

        {!isLoading && !conflictInfo && errorMessage && (
          <div
            role="alert"
            className="animate-page-enter flex items-start gap-3 rounded-2xl bg-[#f9efec] px-5 py-4 text-[#8c3d35]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
            <div className="text-[0.94rem] leading-relaxed">
              <p className="font-semibold">無法取得 AI 推薦</p>
              <p className="mt-0.5">{errorMessage}</p>
            </div>
          </div>
        )}

        {!isLoading && !conflictInfo && !errorMessage && recommendation && (
          <div className="animate-page-enter rounded-2xl bg-[var(--color-cream)] p-5 sm:p-7">
            <div className="flex flex-col gap-1.5 pb-4 border-b border-[rgba(89,118,85,0.12)]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[0.86rem] font-medium text-[var(--color-ink-muted)]">
                  推薦餐點
                </span>
                {lastConditionSummary && (
                  <span className="text-[0.84rem] text-[var(--color-ink-muted)]">
                    {lastConditionSummary}
                  </span>
                )}
              </div>
              <h3 className="text-[1.45rem] sm:text-[1.6rem] font-bold tracking-[-0.01em] text-[var(--color-sage)]">
                {recommendation.mealName}
              </h3>
            </div>

            <dl className="grid grid-cols-1 gap-4 py-5 sm:grid-cols-3 border-b border-[rgba(89,118,85,0.12)]">
              <div>
                <dt className="text-[0.84rem] font-semibold text-[var(--color-ink-muted)]">
                  預估價格
                </dt>
                <dd className="mt-1 text-[0.98rem] font-semibold text-[var(--color-ink)]">
                  {recommendation.estimatedPrice}
                </dd>
              </div>
              <div>
                <dt className="text-[0.84rem] font-semibold text-[var(--color-ink-muted)]">
                  份量說明
                </dt>
                <dd className="mt-1 text-[0.98rem] font-medium text-[var(--color-ink)]">
                  {recommendation.portionNote}
                </dd>
              </div>
              <div>
                <dt className="text-[0.84rem] font-semibold text-[var(--color-ink-muted)]">
                  健康特色
                </dt>
                <dd className="mt-1 text-[0.98rem] font-medium text-[var(--color-ink)]">
                  {recommendation.healthFeature}
                </dd>
              </div>
            </dl>

            <div className="pt-4">
              <p className="text-[0.84rem] font-semibold text-[var(--color-ink-muted)]">
                推薦原因
              </p>
              <p className="mt-1.5 text-[0.98rem] leading-[1.7] text-[var(--color-ink)]">
                {recommendation.reason}
              </p>
              <p className="mt-4 text-[0.82rem] leading-relaxed text-[var(--color-ink-muted)]">
                ＊價格為 AI 估計值，非店家即時價格，實際售價依店家公告為準。
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
