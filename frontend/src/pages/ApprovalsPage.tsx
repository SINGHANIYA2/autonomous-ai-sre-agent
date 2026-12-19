import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FlaskConical, Play, ShieldCheck, X } from 'lucide-react';
import { sreApi } from '../services/api';
import { RemediationRequest } from '../types/api';

const FILTER_TABS = ['ALL', 'PENDING_POLICY', 'PENDING_APPROVAL', 'APPROVED', 'SUCCEEDED', 'FAILED'];

function riskBadge(risk: string) {
  const r = risk.toUpperCase();
  if (r === 'HIGH' || r === 'CRITICAL') return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  if (r === 'MEDIUM') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
}

function statusBadge(status: string) {
  if (status === 'SUCCEEDED' || status === 'APPROVED') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  if (status === 'FAILED' || status === 'REJECTED') return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  if (status === 'PENDING_APPROVAL') return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  return 'bg-slate-800 text-amber-300 border-slate-700';
}

export function ApprovalsPage() {
  const qc = useQueryClient();
  const remQ = useQuery({ queryKey: ['remediations'], queryFn: sreApi.listRemediations });
  const [selected, setSelected] = useState<RemediationRequest | null>(null);
  const [filter, setFilter] = useState('ALL');
  const [reasonInput, setReasonInput] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);

  const refresh = (updated?: RemediationRequest) => {
    if (updated) setSelected(updated);
    qc.invalidateQueries({ queryKey: ['remediations'] });
    qc.invalidateQueries({ queryKey: ['incidents'] });
  };

  const policyMut = useMutation({
    mutationFn: (id: string) => sreApi.evaluatePolicy(id),
    onSuccess: (res) => {
      setFeedback({ text: `Policy evaluated: ${res.remediation.status}` });
      refresh(res.remediation);
    },
    onError: (e) => setFeedback({ text: e instanceof Error ? e.message : 'Policy check failed', error: true }),
  });

  const approveMut = useMutation({
    mutationFn: (id: string) => sreApi.approveRemediation(id, reasonInput || 'Approved via SRE Control Plane'),
    onSuccess: (res) => {
      setReasonInput('');
      setFeedback({ text: 'Remediation approved by authorized Approver.' });
      refresh(res.remediation);
    },
    onError: (e) => setFeedback({ text: e instanceof Error ? e.message : 'Approval failed', error: true }),
  });

  const rejectMut = useMutation({
    mutationFn: (id: string) => sreApi.rejectRemediation(id, reasonInput || 'Rejected via SRE Control Plane'),
    onSuccess: (res) => {
      setReasonInput('');
      setFeedback({ text: 'Remediation rejected and incident escalated.' });
      refresh(res.remediation);
    },
    onError: (e) => setFeedback({ text: e instanceof Error ? e.message : 'Rejection failed', error: true }),
  });

  const execMut = useMutation({
    mutationFn: ({ id, dryRun }: { id: string; dryRun: boolean }) => sreApi.executeRemediation(id, dryRun),
    onSuccess: (res, vars) => {
      setFeedback({
        text: vars.dryRun
          ? 'Sandbox dry-run validated (no target mutation).'
          : `Execution finished; Incident status: ${res.incident.status}`,
      });
      refresh(res.remediation);
    },
    onError: (e) => setFeedback({ text: e instanceof Error ? e.message : 'Execution failed', error: true }),
  });

  const all = remQ.data?.remediations ?? [];
  const filtered = filter === 'ALL' ? all : all.filter((r) => r.status === filter);
  const activeItem = selected ? all.find((r) => r.id === selected.id) ?? selected : filtered[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Approvals & Sandboxed Execution</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Deterministic policy gate, human sign-off, dry-run validation, and isolated execution.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition ${
                filter === tab
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm ${
            feedback.error
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
              : 'bg-sky-500/15 border-sky-500/30 text-sky-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-400">
          No remediation requests match "{filter}".
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue */}
          <div className="lg:col-span-5 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
            {filtered.map((rem) => {
              const isSelected = activeItem?.id === rem.id;
              return (
                <div
                  key={rem.id}
                  onClick={() => setSelected(rem)}
                  className={`cursor-pointer bg-slate-900/90 border rounded-2xl p-4 transition-all ${
                    isSelected
                      ? 'border-emerald-500 shadow-lg shadow-emerald-950/30'
                      : 'border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-white truncate">{rem.actionName}</div>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono shrink-0 ${statusBadge(rem.status)}`}>
                      {rem.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mt-2">
                    <span className="font-mono text-sky-300">{rem.targetService}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${riskBadge(rem.riskLevel)}`}>
                      {rem.riskLevel} RISK
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Workbench */}
          <div className="lg:col-span-7">
            {activeItem && (
              <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-6 space-y-5 sticky top-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">Remediation Action</div>
                    <h2 className="text-xl font-bold text-white mt-0.5">{activeItem.actionName}</h2>
                    <div className="text-xs text-slate-400 mt-1">
                      Target: <span className="font-mono text-sky-300">{activeItem.targetService}</span>
                    </div>
                  </div>
                  <span className={`px-3 py-1 rounded-lg border text-xs font-mono ${statusBadge(activeItem.status)}`}>
                    {activeItem.status}
                  </span>
                </div>

                {/* 4-Stage Stepper */}
                <div className="grid grid-cols-4 gap-2 text-[11px] font-mono">
                  {[
                    { label: '1. Policy Gate', done: activeItem.status !== 'PENDING_POLICY' },
                    {
                      label: '2. Approval',
                      done: ['APPROVED', 'EXECUTING', 'SUCCEEDED', 'FAILED'].includes(activeItem.status),
                    },
                    {
                      label: '3. Dry-Run',
                      done: Boolean(activeItem.executionResult) || activeItem.status === 'SUCCEEDED',
                    },
                    { label: '4. Verified', done: activeItem.status === 'SUCCEEDED' },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className={`px-2.5 py-2 rounded-xl border text-center ${
                        s.done
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-950/60 border-slate-800 text-slate-500'
                      }`}
                    >
                      {s.label}
                    </div>
                  ))}
                </div>

                {/* Details */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400 font-semibold mb-1">Rollback Notes</div>
                    <p className="text-slate-200 leading-relaxed">{activeItem.rollbackNotes}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400 font-semibold mb-1">Prerequisites</div>
                    {activeItem.prerequisites?.length ? (
                      <ul className="list-disc pl-4 space-y-1 text-slate-300">
                        {activeItem.prerequisites.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-500">None specified</p>
                    )}
                  </div>
                </div>

                {activeItem.decisionReason && (
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 text-xs">
                    <span className="text-slate-400 font-semibold">Policy / Decision Note: </span>
                    <span className="text-slate-200">{activeItem.decisionReason}</span>
                  </div>
                )}

                {activeItem.executionResult && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      Latest Execution Result
                    </div>
                    <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-300 overflow-x-auto">
                      {JSON.stringify(activeItem.executionResult, null, 2)}
                    </pre>
                  </div>
                )}

                {/* Action Controls */}
                <div className="pt-2 border-t border-slate-800 space-y-3">
                  {activeItem.status === 'PENDING_APPROVAL' && (
                    <input
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs focus:border-emerald-500 focus:outline-none"
                      placeholder="Optional approval / rejection reason..."
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                    />
                  )}

                  <div className="flex flex-wrap gap-2.5">
                    {activeItem.status === 'PENDING_POLICY' && (
                      <button
                        onClick={() => policyMut.mutate(activeItem.id)}
                        disabled={policyMut.isPending}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold transition"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Evaluate Deterministic Policy
                      </button>
                    )}

                    {activeItem.status === 'PENDING_APPROVAL' && (
                      <>
                        <button
                          onClick={() => approveMut.mutate(activeItem.id)}
                          disabled={approveMut.isPending}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition"
                        >
                          <Check className="w-4 h-4" />
                          Approve Action
                        </button>
                        <button
                          onClick={() => rejectMut.mutate(activeItem.id)}
                          disabled={rejectMut.isPending}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold transition"
                        >
                          <X className="w-4 h-4" />
                          Reject & Escalate
                        </button>
                      </>
                    )}

                    {activeItem.status === 'APPROVED' && (
                      <>
                        <button
                          onClick={() => execMut.mutate({ id: activeItem.id, dryRun: true })}
                          disabled={execMut.isPending}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold transition"
                        >
                          <FlaskConical className="w-4 h-4 text-sky-400" />
                          Run Sandbox Dry-Run
                        </button>
                        <button
                          onClick={() => execMut.mutate({ id: activeItem.id, dryRun: false })}
                          disabled={execMut.isPending}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold transition"
                        >
                          <Play className="w-4 h-4" />
                          Execute & Verify Recovery
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
