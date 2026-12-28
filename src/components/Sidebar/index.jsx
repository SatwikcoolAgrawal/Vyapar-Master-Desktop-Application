import { useEffect, useState } from 'react';
import {
  LuBot,
  LuBuilding2,
  LuChartColumn,
  LuChevronLeft,
  LuFilePlus2,
  LuHistory,
  LuInfo,
  LuLayoutDashboard,
  LuPackage,
  LuSettings,
  LuUsers,
} from 'react-icons/lu';
import { NavLink } from 'react-router-dom';
import LogoIcon from '../../assets/logo.svg';
import { useApi } from '../../lib/useApi';

const SECTIONS = [
  [
    { to: '/dashboard', label: 'Dashboard', Icon: LuLayoutDashboard },
    { to: '/form', label: 'New entry', Icon: LuFilePlus2, end: true },
    { to: '/history', label: 'History', Icon: LuHistory },
    { to: '/parties', label: 'Parties', Icon: LuUsers },
    { to: '/products', label: 'Products', Icon: LuPackage },
    { to: '/analytics', label: 'Analytics', Icon: LuChartColumn },
    { to: '/assistant', label: 'Assistant', Icon: LuBot },
  ],
  [
    { to: '/user', label: 'Business profile', Icon: LuBuilding2 },
    { to: '/settings', label: 'Settings', Icon: LuSettings },
    { to: '/about', label: 'About', Icon: LuInfo },
  ],
];

const linkClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm ${
    isActive ? 'border-teal-400 bg-slate-700 text-white' : 'border-transparent text-slate-300 hover:bg-slate-800 hover:text-white'
  }`;

function SidebarLink({ to, label, Icon, end, open }) {
  return (
    <li>
      <NavLink to={to} end={end} title={open ? undefined : label} className={linkClass}>
        <Icon size={18} aria-hidden="true" className="shrink-0" />
        <span className={open ? 'truncate' : 'sr-only'}>{label}</span>
      </NavLink>
    </li>
  );
}

export default function Sidebar() {
  const [open, setOpen] = useState(true);
  const { data: settings, reload } = useApi(() => window.UserAPI.settings.get());
  const toggleLabel = open ? 'Collapse sidebar' : 'Expand sidebar';

  useEffect(() => {
    window.addEventListener('business-profile-saved', reload);
    return () => window.removeEventListener('business-profile-saved', reload);
  }, [reload]);

  return (
    <aside className={`relative z-10 flex shrink-0 flex-col bg-slate-900 transition-[width] ${open ? 'w-56' : 'w-16'}`}>
      <button
        type="button"
        aria-label={toggleLabel}
        aria-expanded={open}
        title={toggleLabel}
        onClick={() => setOpen(!open)}
        className="absolute -right-3 top-7 rounded-full border border-slate-300 bg-white p-1 text-teal-700 hover:bg-teal-50"
      >
        <LuChevronLeft size={16} aria-hidden="true" className={open ? '' : 'rotate-180'} />
      </button>
      <div className="flex h-20 shrink-0 items-center gap-3 px-3">
        <img src={LogoIcon} alt="" className="h-10 w-10 shrink-0" />
        {open && settings?.businessName && (
          <p title={settings.businessName} className="line-clamp-2 min-w-0 break-words pr-2 text-sm font-medium text-teal-100">
            {settings.businessName}
          </p>
        )}
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:none]">
        {SECTIONS.map((links) => (
          <ul key={links[0].to} className="space-y-1 border-slate-700 [&+&]:mt-4 [&+&]:border-t [&+&]:pt-4">
            {links.map((link) => (
              <SidebarLink key={link.to} {...link} open={open} />
            ))}
          </ul>
        ))}
      </nav>
    </aside>
  );
}
