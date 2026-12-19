import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Clock, Server, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { sreApi } from '../services/api';

export function DashboardPage() {
  const appsQ = useQuery({ queryKey: ['applications'], queryFn: sreApi.listApplications });
  const incQ = useQuery({ queryKey: ['incidents'], queryFn: sreApi.listIncidents });
  const remQ = useQuery({ queryKey: ['remediations'], queryFn: sreApi.listRemediations });
  const auditQ = useQuery({ queryKey: ['audit-verify'], queryFn: sreApi.verifyAuditChain });

  const incidents = incQ.data?.incidents ?? [];
  const openCount = incidents.filter((i) => i.status !== 'RESOLVED').length;
  const resolvedCount = incidents.filter((i) => i.status === 'RESOLVED').length;
  const pendingApprovals = (remQ.data?.remediations ?? []).filter(
    (r) => r.status === 'PENDING_APPROVAL'
  ).length;

  const stats = [
    {
      label: 'Registered Applications',
      value: appsQ.data?.applications.length ?? 0,
      icon: Server,
      color: 'text-sky-400',
      bg: 'bg-sky-500/10 border-sky-500/20',
    },
    {
      label: 'Active / Escalated Incidents',
      value: openCount,
      icon: AlertTriangle,
      color: 'text-amber-400',
      bg: 'bg-amber-500/10 border-amber-500/20',
    },
    {
      label: 'Pending Approvals',
      value: pendingApprovals,
      icon: Clock,
      color: 'text-purple-400',
      bg: 'bg-purple-500/10 border-purple-500/20',
    },
    {
      label: 'Verified Resolved',
      value: resolvedCount,
      icon: CheckCircle2,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10 border-emerald-500/20',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Platform Overview</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Authoritative incident state, GraphRAG investigations, and tamper-evident audit status.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/applications"
            className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs font-medium transition"
          >
            Manage Integrations
          </Link>
          <Link
            to="/graph"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition"
          >
            Open GraphRAG View
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map(({ label, value, icon: Icon, color, bg }) => (
          <div
            key={label}
            className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <div className="text-xs text-slate-400">{label}</div>
              <div className={`text-3xl font-bold mt-1.5 ${color}`}>{value}</div>
            </div>
            <div className={`p-3 rounded-xl border ${bg}`}>
              <Icon className={`w-5 h-5 ${color}`} />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Recent Incidents
            </h2>
            <Link to="/incidents" className="text-xs text-emerald-400 hover:underline">
              View all →
            </Link>
          </div>
          {incidents.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No incidents detected yet. Run detection from the Applications page.
            </p>
          ) : (
            <div className="space-y-2.5">
              {incidents.slice(0, 5).map((inc) => (
                <div
                  key={inc.id}
                  className="flex items-center justify-between bg-slate-950/70 border border-slate-800/70 rounded-xl px-4 py-3 text-xs"
                >
                  <div className="min-w-0 pr-3">
                    <div className="font-medium text-slate-200 truncate">{inc.title}</div>
                    <div className="text-slate-400 mt-0.5">
                      Services: {inc.affectedServices.join(', ') || 'n/a'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 font-mono">
                      {inc.severity}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono">
                      {inc.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="p-2.5 w-fit rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <h2 className="font-semibold text-sm">Tamper-Evident Audit Hash Chain</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Every auth, integration, detection, approval, and execution event is cryptographically chained with SHA-256.
            </p>
          </div>

          <div className="space-y-3">
            {auditQ.data ? (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold text-center ${
                  auditQ.data.valid
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                }`}
              >
                {auditQ.data.valid
                  ? `CHAIN VALID (${auditQ.data.checkedCount} entries)`
                  : `TAMPER DETECTED @ #${auditQ.data.brokenAtSequence}`}
              </div>
            ) : (
              <div className="text-xs text-slate-400 text-center">Verifying chain...</div>
            )}
            <button
              onClick={() => auditQ.refetch()}
              className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium transition"
            >
              Re-Verify Integrity
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
