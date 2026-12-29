import { useEffect, useState } from 'react';
import {
  LuBot,
  LuBuilding2,
  LuChartColumn,
  LuFilePlus2,
  LuHistory,
  LuInfo,
  LuLayoutDashboard,
  LuPackage,
  LuPalette,
  LuPanelLeftClose,
  LuPanelLeftOpen,
  LuSettings,
  LuUsers,
} from 'react-icons/lu';
import { NavLink } from 'react-router-dom';
import LogoIcon from '../../assets/logo.svg';
import { useApi } from '../../lib/useApi';
import { shortcutLabel } from '../useShortcut';

const SECTIONS = [
  [
    { to: '/dashboard', label: 'Dashboard', Icon: LuLayoutDashboard },
    { to: '/form', label: 'New entry', Icon: LuFilePlus2, end: true, shortcut: 'n' },
    { to: '/history', label: 'History', Icon: LuHistory },
    { to: '/parties', label: 'Parties', Icon: LuUsers },
    { to: '/products', label: 'Products', Icon: LuPackage },
    { to: '/analytics', label: 'Analytics', Icon: LuChartColumn },
    { to: '/assistant', label: 'Assistant', Icon: LuBot },
  ],
  [
    { to: '/user', label: 'Business profile', Icon: LuBuilding2 },
    { to: '/bill-design', label: 'Bill design', Icon: LuPalette },
    { to: '/settings', label: 'Settings', Icon: LuSettings },
    { to: '/about', label: 'About', Icon: LuInfo },
  ],
];

const ITEM = 'flex min-h-9 w-full items-center gap-3 rounded-r border-l-[3px] px-3 text-sm';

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
  const toggleLabel = open ? 'Collapse sidebar' : 'Expand sidebar';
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
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto pr-2 [scrollbar-width:none]">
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
          {open && 'Collapse'}
        </button>
      </div>
    </aside>
  );
}
