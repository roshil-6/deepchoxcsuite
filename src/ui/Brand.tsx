import { useId } from 'preact/hooks';
import { BRAND, MARK, STUDIO } from '@/brand';

export function Mark({ size = 34 }: { size?: number }) {
  const id = useId();
  return (
    <svg class="mark" width={size * 0.917} height={size} viewBox="-5 -5 110 120" aria-hidden="true">
      <linearGradient id={id} x1="25" y1="0" x2="68" y2="112" gradientUnits="userSpaceOnUse"><stop stop-color="#f4eaff" /><stop offset=".42" stop-color="#d7b8fa" /><stop offset="1" stop-color="#9e66ed" /></linearGradient>
      <path d={MARK} fill={`url(#${id})`} />
    </svg>
  );
}
/** Mark and name side by side, as in the header. */
export const Lockup = ({ size }: { size?: number }) => <><Mark size={size} /><span class="wordmark"><b>{BRAND.toLowerCase()}</b><i>by {STUDIO}</i></span></>;
