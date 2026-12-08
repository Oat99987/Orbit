/**
 * Small, dependency-free icon set. Every icon inherits `currentColor` and
 * accepts a className, so it works anywhere a text glyph used to.
 */
function Svg({ children, className = 'h-5 w-5', ...props }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const IconSearch = (props) => <Svg {...props}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
export const IconGrid = (props) => <Svg {...props}><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></Svg>;
export const IconCommands = (props) => <Svg {...props}><path d="m5 7 5 5-5 5" /><path d="M13 17h6" /></Svg>;
export const IconCommand = IconCommands;
export const IconSliders = (props) => <Svg {...props}><path d="M4 6h9" /><path d="M17 6h3" /><circle cx="15" cy="6" r="2" /><path d="M4 12h3" /><path d="M11 12h9" /><circle cx="9" cy="12" r="2" /><path d="M4 18h9" /><path d="M17 18h3" /><circle cx="15" cy="18" r="2" /></Svg>;
export const IconChart = (props) => <Svg {...props}><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></Svg>;
export const IconShield = (props) => <Svg {...props}><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" /><path d="m9.5 12 1.8 1.8 3.4-3.6" /></Svg>;
export const IconDatabase = (props) => <Svg {...props}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5" /><path d="M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7" /></Svg>;
export const IconChevron = (props) => <Svg {...props}><path d="m6 9 6 6 6-6" /></Svg>;
export const IconArrowRight = (props) => <Svg {...props}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></Svg>;
export const IconArrowLeft = (props) => <Svg {...props}><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></Svg>;
export const IconExternal = (props) => <Svg {...props}><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>;
export const IconClose = (props) => <Svg {...props}><path d="M6 6 18 18" /><path d="M18 6 6 18" /></Svg>;
export const IconMenu = (props) => <Svg {...props}><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" /></Svg>;
export const IconSpark = (props) => <Svg {...props}><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 17 .6 1.7L21.5 19l-1.9.6L19 21.5l-.6-1.9-1.9-.6 1.9-.3L19 17Z" /></Svg>;
export const IconBolt = (props) => <Svg {...props}><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></Svg>;
export const IconLock = (props) => <Svg {...props}><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></Svg>;
export const IconUsers = (props) => <Svg {...props}><circle cx="9" cy="8" r="3.5" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.5a6 6 0 0 1 3 5.5" /></Svg>;
export const IconDownload = (props) => <Svg {...props}><path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M4 20h16" /></Svg>;
export const IconTrash = (props) => <Svg {...props}><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7 7 21h10l1-14" /><path d="M10 11v6" /><path d="M14 11v6" /></Svg>;
export const IconRefresh = (props) => <Svg {...props}><path d="M20 11a8 8 0 0 0-14-5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14 5l2-2" /><path d="M20 20v-4h-4" /></Svg>;
export const IconCheck = (props) => <Svg {...props}><path d="m5 13 4 4L19 7" /></Svg>;
export const IconPalette = (props) => <Svg {...props}><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H13a2 2 0 0 1 0-4h4a4 4 0 0 0 4-4 6 6 0 0 0-9-6Z" /><circle cx="7.5" cy="11" r="1" fill="currentColor" stroke="none" /><circle cx="10" cy="7" r="1" fill="currentColor" stroke="none" /><circle cx="15" cy="7.5" r="1" fill="currentColor" stroke="none" /></Svg>;
export const IconLayers = (props) => <Svg {...props}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></Svg>;
export const IconClock = (props) => <Svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;
export const IconCopy = (props) => <Svg {...props}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></Svg>;
export const IconLogout = (props) => <Svg {...props}><path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5" /><path d="M15 8l4 4-4 4" /><path d="M19 12H9" /></Svg>;
export const IconInfo = (props) => <Svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></Svg>;
