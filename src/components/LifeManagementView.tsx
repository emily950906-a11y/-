import { ArrowLeft, Clock, Droplets } from 'lucide-react';
import { useState } from 'react';
import { SleepTimelineView } from './SleepTimelineView';
import { WaterTrackerView } from './WaterTrackerView';

export type LifeTab = 'sleep' | 'water';

interface LifeManagementViewProps {
  onBack: () => void;
  activeTab?: LifeTab;
  onTabChange?: (tab: LifeTab) => void;
}

export function LifeManagementView({
  onBack,
  activeTab: controlledTab,
  onTabChange,
}: LifeManagementViewProps) {
  const [internalTab, setInternalTab] = useState<LifeTab>('sleep');
  const activeTab = controlledTab ?? internalTab;

  const setActiveTab = (nextTab: LifeTab) => {
    setInternalTab(nextTab);
    onTabChange?.(nextTab);
  };

  return (
    <div className="animate-page-enter flex flex-1 flex-col gap-6 sm:gap-7">
      {/* Shared header row with Back button */}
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
            {activeTab === 'sleep'
              ? '設定最晚睡覺時間，倒推出今晚剛剛好的行程節奏'
              : '設定喝水目標與時段提醒，輕鬆養成每日補水習慣'}
          </p>
        </div>
      </div>

      {/* Clean segmented tab switcher */}
      <div
        role="tablist"
        aria-label="生活管理功能切換"
        className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[var(--color-cream-soft)] p-1.5 sm:max-w-md"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sleep'}
          onClick={() => setActiveTab('sleep')}
          className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 text-[0.94rem] font-semibold whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer ${
            activeTab === 'sleep'
              ? 'bg-[var(--color-surface)] text-[var(--color-sage)] shadow-[0_2px_10px_-2px_rgba(72,96,68,0.18)]'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
          }`}
        >
          <Clock className="h-4 w-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
          <span>睡眠時間軸</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'water'}
          onClick={() => setActiveTab('water')}
          className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 text-[0.94rem] font-semibold whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-sage)] cursor-pointer ${
            activeTab === 'water'
              ? 'bg-[var(--color-surface)] text-[var(--color-sage)] shadow-[0_2px_10px_-2px_rgba(72,96,68,0.18)]'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
          }`}
        >
          <Droplets className="h-4 w-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
          <span>每日喝水管理</span>
        </button>
      </div>

      {/* Tab content kept mounted so drafts and computed timelines stay intact */}
      <div className={activeTab === 'sleep' ? 'flex flex-1 flex-col' : 'hidden'}>
        <SleepTimelineView key="sleep" onBack={onBack} hideHeader />
      </div>
      <div className={activeTab === 'water' ? 'flex flex-1 flex-col' : 'hidden'}>
        <WaterTrackerView key="water" />
      </div>
    </div>
  );
}
