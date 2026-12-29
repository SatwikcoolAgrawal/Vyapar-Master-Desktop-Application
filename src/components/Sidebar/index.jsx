import { useEffect, useState } from 'react';
import {
  LuBookOpenText,
  LuBot,
  LuBuilding2,
  LuChartColumn,
  LuCircleHelp,
  LuFilePlus2,
  LuHardDriveDownload,
  LuHouse,
  LuPackage,
  LuPalette,
  LuPanelLeftClose,
  LuPanelLeftOpen,
  LuReceiptText,
  LuSettings,
  LuUsers,
} from 'react-icons/lu';
import { NavLink } from 'react-router-dom';
import LogoIcon from '../../assets/logo.svg';
import { useApi } from '../../lib/useApi';
import { shortcutLabel } from '../useShortcut';

const SECTIONS = [
  [
    { to: '/dashboard', label: 'Home', Icon: LuHouse },
    { to: '/form', label: 'New bill', Icon: LuFilePlus2, end: true, shortcut: 'n' },
    { to: '/history', label: 'Bills', Icon: LuReceiptText },
    { to: '/parties', label: 'Parties', Icon: LuUsers },
    { to: '/products', label: 'Products', Icon: LuPackage },
    { to: '/analytics', label: 'Reports', Icon: LuChartColumn },
    { to: '/accounts', label: 'Accounts', Icon: LuBookOpenText },
    { to: '/assistant', label: 'Assistant', Icon: LuBot },
  ],
  [
    { to: '/user', label: 'Business details', Icon: LuBuilding2 },
    { to: '/bill-design', label: 'Bill design', Icon: LuPalette },
    { to: '/files', label: 'Backup and files', Icon: LuHardDriveDownload },
    { to: '/settings', label: 'Settings', Icon: LuSettings },
    { to: '/help', label: 'Help', Icon: LuCircleHelp },
  ],
];

// The rows get lower in a short window, so that Settings and Help stay in view.
const ITEM = 'flex min-h-[clamp(1.5rem,5vh,2.25rem)] w-full items-center gap-3 rounded-r border-l-[3px] px-3 text-sm';

const linkClass = ({ isActive }) =>
  `${ITEM} ${isActive ? 'border-thread bg-cover-deep font-semibold text-paper' : 'border-transparent text-cover-text hover:bg-cover-deep'}`;

function SidebarLink({ to, label, Icon, end, shortcut, open }) {
  return (
    <li>
      <NavLink
        to={to}
        end={end}
        title={open ? undefined : label}
        aria-keyshortcuts={shortcut && `Control+${shortcut.toUpperCase()} Meta+${shortcut.toUpperCase()}`}
        className={linkClass}
      >
        <Icon size={18} aria-hidden="true" className="shrink-0" />
        <span className={open ? 'truncate' : 'sr-only'}>{label}</span>
        {open && shortcut && (
          <kbd aria-hidden="true" className="ml-auto font-sans text-xs font-normal">
            {shortcutLabel(shortcut)}
          </kbd>
        )}
      </NavLink>
    </li>
  );
}

export default function Sidebar() {
  const [open, setOpen] = useState(true);
  const { data: settings, reload } = useApi(() => window.UserAPI.settings.get());
  const toggleLabel = open ? 'Make the menu small' : 'Show the menu names';
  const ToggleIcon = open ? LuPanelLeftClose : LuPanelLeftOpen;

  useEffect(() => {
    window.addEventListener('business-profile-saved', reload);
    return () => window.removeEventListener('business-profile-saved', reload);
  }, [reload]);

  return (
    <aside className={`on-cover flex shrink-0 flex-col bg-cover transition-[width] ${open ? 'w-56' : 'w-16'}`}>
      <div className={`flex shrink-0 items-center gap-3 pb-5 pt-3 ${open ? 'px-5' : 'px-3'}`}>
        <img src={LogoIcon} alt="" className="h-10 w-10 shrink-0" />
        {open && settings?.businessName && (
          <p title={settings.businessName} className="line-clamp-2 min-w-0 break-words text-base font-semibold leading-5 text-paper">
            {settings.businessName}
          </p>
        )}
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto pr-2 [scrollbar-color:theme(colors.cover.text)_transparent] [scrollbar-width:thin]">
        {SECTIONS.map((links) => (
          <ul key={links[0].to} className="space-y-0.5 border-cover-line [&+&]:mt-4 [&+&]:border-t [&+&]:pt-4">
            {links.map((link) => (
              <SidebarLink key={link.to} {...link} open={open} />
            ))}
          </ul>
        ))}
      </nav>
      <div className="shrink-0 py-3 pr-2">
        <button
          type="button"
          aria-label={toggleLabel}
          aria-expanded={open}
          title={toggleLabel}
          onClick={() => setOpen(!open)}
          className={`${ITEM} border-transparent text-cover-text hover:bg-cover-deep`}
        >
          <ToggleIcon size={18} aria-hidden="true" className="shrink-0" />
          {open && 'Smaller menu'}
        </button>
      </div>
    </aside>
  );
}
