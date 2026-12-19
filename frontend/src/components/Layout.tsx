import { Link, useLocation } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileText,
  GitFork,
  LogOut,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { User } from '../types/api';

interface LayoutProps {
  user: User;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: Activity },
  { to: '/applications', label: 'Applications', icon: Server },
  { to: '/telemetry', label: 'Metrics & Logs', icon: BarChart3 },
  { to: '/incidents', label: 'Incidents & RCA', icon: AlertTriangle },
  { to: '/graph', label: 'GraphRAG Graph', icon: GitFork },
  { to: '/approvals', label: 'Approvals & Exec', icon: CheckCircle2 },
  { to: '/audit', label: 'Audit Chain', icon: FileText },
];

export function Layout({ user, onLogout, children }: LayoutProps) {
  const location = useLocation();
  const currentTitle = NAV_ITEMS.find((n) => n.to === location.pathname)?.label ?? 'Control Plane';

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      <aside className="w-64 shrink-0 bg-slate-900/90 border-r border-slate-800/80 flex flex-col">
        <div className="p-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-wide text-white">AI SRE AGENT</div>
            <div className="text-[11px] text-slate-400">GraphRAG Control Plane</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const active = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 text-emerald-300 border border-emerald-500/30 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 m-3 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs space-y-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Signed in as</div>
            <div className="font-medium text-slate-200 truncate mt-0.5">{user.email}</div>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-slate-800/70">
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[11px]">
              {user.role}
            </span>
            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 text-slate-400 hover:text-rose-400 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-slate-800/80 bg-slate-900/40 backdrop-blur px-6 flex items-center justify-between shrink-0">
          <div className="text-sm font-medium text-slate-300">{currentTitle}</div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Authoritative Control Plane</span>
          </div>
        </header>
        <main className="flex-1 p-6 overflow-y-auto max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
