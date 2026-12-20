import { cn } from '../../lib/utils';

export function BrandMark({
  className,
  showSubtitle = false,
}: {
  className?: string;
  showSubtitle?: boolean;
}) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#102A43] text-white">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M4 7.5C4 6.11929 5.11929 5 6.5 5H17.5C18.8807 5 20 6.11929 20 7.5V10.5C20 11.8807 18.8807 13 17.5 13H6.5C5.11929 13 4 11.8807 4 10.5V7.5Z"
            fill="#70B7E8"
          />
          <path
            d="M4 15.5C4 14.6716 4.67157 14 5.5 14H18.5C19.3284 14 20 14.6716 20 15.5V16.5C20 17.8807 18.8807 19 17.5 19H6.5C5.11929 19 4 17.8807 4 16.5V15.5Z"
            fill="white"
          />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[14px] font-semibold tracking-tight text-[#102A43]">
          Blanket Run
        </div>
        {showSubtitle && (
          <div className="truncate text-[10px] font-medium tracking-wide text-[#64748B]">
            WINTER RELIEF OPS
          </div>
        )}
      </div>
    </div>
  );
}
