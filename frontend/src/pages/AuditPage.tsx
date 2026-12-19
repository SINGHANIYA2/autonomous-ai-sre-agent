import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck } from 'lucide-react';
import { sreApi } from '../services/api';

export function AuditPage() {
  const logsQ = useQuery({ queryKey: ['audit-logs'], queryFn: sreApi.listAuditLogs });
  const verifyQ = useQuery({ queryKey: ['audit-verify'], queryFn: sreApi.verifyAuditChain });
  const [filter, setFilter] = useState('');

  const logs = (logsQ.data?.logs ?? []).filter(
    (l) =>
      !filter ||
      l.action.toLowerCase().includes(filter.toLowerCase()) ||
      l.actorRole.toLowerCase().includes(filter.toLowerCase()) ||
      l.entryHash.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tamper-Evident Audit Log</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Append-only log protected by sequential SHA-256 cryptographic hash chaining.
          </p>
        </div>
        <button
          onClick={() => verifyQ.refetch()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition"
        >
          <ShieldCheck className="w-4 h-4" />
          Verify SHA-256 Chain
        </button>
      </div>

      {verifyQ.data && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            verifyQ.data.valid
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-200'
          }`}
        >
          Chain Status: {verifyQ.data.valid ? 'VALID' : 'TAMPERED'} ({verifyQ.data.checkedCount} entries verified)
        </div>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
        <input
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm focus:border-emerald-500 focus:outline-none"
          placeholder="Filter by action, role, or SHA-256 hash..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950/90 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3.5">Seq</th>
              <th className="px-4 py-3.5">Action</th>
              <th className="px-4 py-3.5">Role</th>
              <th className="px-4 py-3.5">Resource</th>
              <th className="px-4 py-3.5">Entry Hash (SHA-256)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {logs.map((log) => (
              <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                <td className="px-4 py-3 font-mono text-slate-400">#{log.sequence}</td>
                <td className="px-4 py-3 font-semibold text-slate-100">{log.action}</td>
                <td className="px-4 py-3">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[11px]">
                    {log.actorRole}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-300">{log.resourceType}</td>
                <td className="px-4 py-3 font-mono text-slate-400 truncate max-w-[260px]" title={log.entryHash}>
                  {log.entryHash}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
