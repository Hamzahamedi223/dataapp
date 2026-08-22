import type { SVGProps } from 'react';

/**
 * Hand-authored icon set (no external icon package — this app runs fully
 * offline, so nothing that could require a CDN/npm-registry fetch at build
 * time). Consistent 24x24 stroke style, currentColor, 1.75 stroke width.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base(props: IconProps) {
  const { size = 20, ...rest } = props;
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    ...rest,
  };
}

export const IconSearch = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.3-4.3" />
  </svg>
);

export const IconBarcode = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 5v14M8 5v14M11 5v14M14 5v14M17 5v14M20 5v14" strokeWidth={1.6} />
  </svg>
);

export const IconCart = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="20" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="18" cy="20" r="1.4" fill="currentColor" stroke="none" />
    <path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 8H6" />
  </svg>
);

export const IconUser = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
  </svg>
);

export const IconUsers = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="8" r="3" />
    <path d="M2.5 19.5c1-3 3.4-4.6 6.5-4.6s5.5 1.6 6.5 4.6" />
    <path d="M16 4.2a3 3 0 0 1 0 5.8" />
    <path d="M15.5 15c2.6.3 4.2 1.8 5 4.5" />
  </svg>
);

export const IconPause = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </svg>
);

export const IconHistory = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v4.5H7.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

export const IconRefund = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 12a8 8 0 1 0 2.3-5.6" />
    <path d="M4 4v4.5h4.5" />
  </svg>
);

export const IconTag = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12.6 3H6a2 2 0 0 0-2 2v6.6c0 .5.2 1 .6 1.4l9 9c.8.8 2 .8 2.8 0l6.2-6.2c.8-.8.8-2 0-2.8l-9-9c-.4-.4-.9-.6-1.4-.6Z" />
    <circle cx="8.2" cy="8.2" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

export const IconSettings = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.4-2.4 1a7.7 7.7 0 0 0-1.7-1L15 3h-6l-.3 2.6a7.7 7.7 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.4 2.4-1c.5.4 1.1.8 1.7 1L9 21h6l.3-2.6c.6-.2 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.5Z" />
  </svg>
);

export const IconCash = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <circle cx="12" cy="12" r="3" />
    <path d="M6 9v0M18 15v0" />
  </svg>
);

export const IconCard = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.5" y="5" width="19" height="14" rx="2.2" />
    <path d="M2.5 10h19" />
    <path d="M6 15h4" />
  </svg>
);

export const IconSplit = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3v18" strokeDasharray="2.5 3" />
    <rect x="2.5" y="6" width="8" height="12" rx="1.6" />
    <rect x="13.5" y="6" width="8" height="12" rx="1.6" />
  </svg>
);

export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 12.5l5.2 5.2L20 6.5" />
  </svg>
);

export const IconCheckCircle = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.3l2.6 2.6L16 9" />
  </svg>
);

export const IconX = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 5l14 14M19 5L5 19" />
  </svg>
);

export const IconXCircle = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </svg>
);

export const IconChevronDown = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const IconChevronRight = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

export const IconAlertTriangle = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4.5 21.5 20h-19L12 4.5Z" />
    <path d="M12 10v4.2" />
    <circle cx="12" cy="17.4" r="0.15" fill="currentColor" />
  </svg>
);

export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 10.8v5.7" />
    <circle cx="12" cy="7.7" r="0.15" fill="currentColor" />
  </svg>
);

export const IconAlertCircle = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5" />
    <circle cx="12" cy="16.5" r="0.15" fill="currentColor" />
  </svg>
);

export const IconPackage = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9Z" />
    <path d="M3.7 7.6 12 12l8.3-4.4" />
    <path d="M12 12v9" />
  </svg>
);

export const IconTrendingUp = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 17l6.5-6.5 4 4L21 6" />
    <path d="M15 6h6v6" />
  </svg>
);

export const IconClock = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5.3l3.5 2" />
  </svg>
);

export const IconMoon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />
  </svg>
);

export const IconSun = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.3M12 19.2v2.3M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
  </svg>
);

export const IconMenu = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 6.5h16M4 12h16M4 17.5h16" />
  </svg>
);

export const IconPrinter = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6.5 8.5V3.5h11v5" />
    <rect x="3.5" y="8.5" width="17" height="8" rx="1.6" />
    <path d="M6.5 15.5h11v5h-11Z" />
  </svg>
);

export const IconPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconMinus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12h14" />
  </svg>
);

export const IconTrash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 7h16" />
    <path d="M9 7V4.8c0-.4.4-.8.9-.8h4.2c.5 0 .9.4.9.8V7" />
    <path d="M6.5 7 7.3 19.4c0 .9.8 1.6 1.7 1.6h6c.9 0 1.6-.7 1.7-1.6L17.5 7" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

export const IconWifi = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 9a13 13 0 0 1 17 0" />
    <path d="M6.5 12.8a8.5 8.5 0 0 1 11 0" />
    <path d="M9.7 16.4a4 4 0 0 1 4.6 0" />
    <circle cx="12" cy="19.3" r="0.2" fill="currentColor" />
  </svg>
);

export const IconWifiOff = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 3l18 18" />
    <path d="M3.5 9a13 13 0 0 1 6.9-3.6M20.5 9a13 13 0 0 0-3.9-2.7" />
    <path d="M6.5 12.8a8.5 8.5 0 0 1 3.2-2M17.5 12.8a8.5 8.5 0 0 0-1.8-1.6" />
    <path d="M9.7 16.4a4 4 0 0 1 4.6 0" />
    <circle cx="12" cy="19.3" r="0.2" fill="currentColor" />
  </svg>
);

export const IconStore = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 9 4.7 4h14.6l1.2 5" />
    <path d="M3.5 9a2.6 2.6 0 0 0 5 1.1A2.6 2.6 0 0 0 13.5 9a2.6 2.6 0 0 0 5 1.1A2.6 2.6 0 0 0 20.5 9" />
    <path d="M5 10.5V20h14v-9.5" />
    <path d="M10 20v-5.5h4V20" />
  </svg>
);

export const IconLogOut = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 4H5.8A1.8 1.8 0 0 0 4 5.8v12.4A1.8 1.8 0 0 0 5.8 20H9" />
    <path d="M15.5 16 20 12l-4.5-4" />
    <path d="M20 12H9" />
  </svg>
);

export const IconArrowLeft = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M19 12H5M5 12l6-6M5 12l6 6" />
  </svg>
);

export const IconEye = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.6" />
  </svg>
);

export const IconGrid = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.2" />
  </svg>
);

export const IconStar = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5l2.6 5.5 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6-4.4-4.1 6-.7Z" />
  </svg>
);

export const IconBuilding = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="4" y="3.5" width="11" height="17" rx="1" />
    <rect x="15" y="9.5" width="5" height="11" rx="1" />
    <path d="M7 7.5h1.2M11 7.5h1.2M7 11.5h1.2M11 11.5h1.2M7 15.5h1.2M11 15.5h1.2" />
  </svg>
);

export const IconDownload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5v11.5" />
    <path d="M7.5 10.5 12 15l4.5-4.5" />
    <path d="M4.5 18.5h15" />
  </svg>
);

export const IconFileText = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7 3.5h7l4 4v13h-11Z" />
    <path d="M14 3.5v4h4" />
    <path d="M9.5 12.5h5M9.5 15.5h5M9.5 9.5h2" />
  </svg>
);

export const IconShield = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5 19.5 6.5v5.5c0 5-3.3 7.8-7.5 9-4.2-1.2-7.5-4-7.5-9V6.5Z" />
    <path d="M9 12l2.2 2.2L15.5 9.5" />
  </svg>
);

export const IconDatabase = (p: IconProps) => (
  <svg {...base(p)}>
    <ellipse cx="12" cy="6" rx="7.5" ry="2.8" />
    <path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" />
    <path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
  </svg>
);

export const IconClipboard = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="6" y="4.5" width="12" height="16" rx="1.6" />
    <rect x="9" y="3" width="6" height="3" rx="1" />
    <path d="M9 11h6M9 14.5h6M9 18h4" />
  </svg>
);

export const IconPercent = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 19 19 5" />
    <circle cx="7" cy="7" r="2.3" />
    <circle cx="17" cy="17" r="2.3" />
  </svg>
);

export const IconLayoutDashboard = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="3.5" width="8" height="9" rx="1.3" />
    <rect x="13.5" y="3.5" width="7" height="5" rx="1.3" />
    <rect x="13.5" y="10.5" width="7" height="10" rx="1.3" />
    <rect x="3.5" y="14.5" width="8" height="6" rx="1.3" />
  </svg>
);

export const IconReceipt = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 3.5h12v17l-2.2-1.5-2.2 1.5-2.2-1.5-2.2 1.5-2.2-1.5L6 20.5Z" />
    <path d="M9 8h6M9 11.5h6M9 15h4" />
  </svg>
);

export const IconLock = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="5" y="10.5" width="14" height="9.5" rx="1.8" />
    <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
  </svg>
);

export const IconTarget = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

export const IconMoreHorizontal = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconScale = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5v17" />
    <path d="M6.5 6.5h11" />
    <path d="M6.5 6.5 3 13.5h7L6.5 6.5Zm11 0-3.5 7h7l-3.5-7Z" />
    <path d="M9 20.5h6" />
  </svg>
);

export const IconBox = IconPackage;

export const IconTruck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 7h11v9h-11Z" />
    <path d="M13.5 10.5h4l3 3v2.5h-7Z" />
    <circle cx="7" cy="18" r="1.6" />
    <circle cx="17" cy="18" r="1.6" />
  </svg>
);
