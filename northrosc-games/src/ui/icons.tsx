const PATHS = {
  home: 'M3 11 12 4l9 7M6 9.5V20h4v-6h4v6h4V9.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 21 21',
  heart: 'M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c.6-4.4 3.6-7 8-7s7.4 2.6 8 7',
  play: 'M7 4.500v15L19.5 12 7 4.500Z',
  pause: 'M8 5v14M16 5v14',
  back: 'M14 5l-7 7 7 7',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  bot: 'M5 9h14v9H5zM12 9V5M9 13v1.500M15 13v1.500M2.5 12v3M21.5 12v3',
  flag: 'M6 21V4M6 5h12l-3 4 3 4H6',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 22, fill = false }: { name: IconName; size?: number; fill?: boolean }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'}
    stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

const HELMETS: [string, string, string][] = [
  ['#F43F8E', '#FBBF24', 'M10 20C16 11 34 9 46 15'],
  ['#22D3EE', '#F4F1FF', 'M24 9v11M30 8.500v11'],
  ['#A3E635', '#17153A', 'M9 24l14-14M16 27l16-18'],
  ['#FBBF24', '#F43F8E', 'M9 25c10-3 14-7 16-16'],
  ['#7C3AED', '#22D3EE', 'M10 21h12l6-12'],
  ['#F4F1FF', '#7C3AED', 'M12 17l9 3 8-11'],
];
export const HELMET_COUNT = HELMETS.length;

export function Helmet({ id, size = 48 }: { id: number; size?: number }) {
  const [shell, stripe, mark] = HELMETS[((id % HELMET_COUNT) + HELMET_COUNT) % HELMET_COUNT]!;
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
      <path d="M8 36C6 19 15 7 30 7c13 0 20 10 20 22v5l-3 12c-1 2-2 3-4 3H20C13 49 9 44 8 36Z" fill={shell} />
      <path d={mark} fill="none" stroke={stripe} stroke-width="4" stroke-linecap="round" />
      <path d="M26 24c8-2 17-2 24 0l-1 11c-7 2-14 2-20 0-3-2-5-8-3-11Z" fill="#0B0A1F" />
      <path d="M31 27c5-1 9-1 14-.500" stroke="#8d86c9" stroke-width="2.2" stroke-linecap="round" fill="none" />
    </svg>
  );
}
