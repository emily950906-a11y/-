interface LifeMateLogoProps {
  onClick?: () => void;
}

export function LifeMateLogo({ onClick }: LifeMateLogoProps) {
  const content = (
    <>
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-sage)] text-white btn-soft-shadow transition-transform duration-200 group-hover:scale-[1.03]"
        aria-hidden="true"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M12 20V11"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M12 13C12 8.5 15.8 5 20 5C20 9.6 16.5 13 12 13Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M12 15C12 11.4 8.9 8.5 5 8.5C5 12.2 8 15 12 15Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 20H15.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span
        className="font-[family-name:var(--font-brand)] text-[1.45rem] font-extrabold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0"
      >
        LifeMate
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group inline-flex min-h-[44px] items-center gap-3 rounded-2xl pr-2 text-left transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-sage)] cursor-pointer"
        aria-label="LifeMate 返回首頁"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="inline-flex min-h-[44px] items-center gap-3">
      {content}
    </div>
  );
}
