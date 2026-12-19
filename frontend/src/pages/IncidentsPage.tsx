import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitFork, Sparkles } from 'lucide-react';
import { sreApi } from '../services/api';
import { Incident } from '../types/api';

const STATUS_TABS = ['ALL', 'OPEN', 'INVESTIGATING', 'PENDING_APPROVAL', 'ESCALATED', 'RESOLVED'];

export function IncidentsPage() {
  const qc = useQueryClient();
  const incQ = useQuery({ queryKey: ['incidents'], queryFn: sreApi.listIncidents });
  const [selected, setSelected] = useState<Incident | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const investigateMut = useMutation({
    mutationFn: (id: string) => sreApi.investigateIncident(id),
    onSuccess: (res) => {
      setSelected(res.incident);
      qc.invalidateQueries({ queryKey: ['incidents'] });
      qc.invalidateQueries({ queryKey: ['remediations'] });
    },
  });

  const allIncidents = incQ.data?.incidents ?? [];
  const filtered =
    statusFilter === 'ALL'
      ? allIncidents
      : allIncidents.filter((i) => i.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Incidents & GraphRAG Root-Cause Analysis</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Evidence-backed LangGraph investigations separating observed facts from ranked hypotheses.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition ${
                statusFilter === tab
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-3 max-h-[75vh] overflow-y-auto pr-1">
          {filtered.map((inc) => (
            <div
              key={inc.id}
              onClick={() => setSelected(inc)}
              className={`cursor-pointer bg-slate-900/90 border rounded-2xl p-4 transition-all ${
                selected?.id === inc.id
                  ? 'border-emerald-500 shadow-lg shadow-emerald-950/30'
                  : 'border-slate-800/80 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-sm text-slate-100">{inc.title}</span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-800 text-amber-300 shrink-0">
                  {inc.status}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-1.5">
                <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 font-mono text-[10px]">
                  {inc.severity}
                </span>
                <span>Services: {inc.affectedServices.join(', ') || 'n/a'}</span>
              </div>
              <div className="mt-3">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    investigateMut.mutate(inc.id);
                  }}
                  disabled={investigateMut.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {investigateMut.isPending ? 'Investigating...' : 'Run LangGraph Investigation'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-4 h-fit sticky top-4">
          {!selected ? (
            <div className="py-16 text-center text-sm text-slate-400">
              Select an incident card to inspect observed facts, hypotheses, and GraphRAG evidence.
            </div>
          ) : (
            <>
              <div className="border-b border-slate-800 pb-3">
                <h2 className="font-bold text-lg text-white">{selected.title}</h2>
                <p className="text-xs text-slate-400 mt-1">{selected.description}</p>
              </div>

              {selected.investigationResult ? (
                <div className="space-y-4 text-sm">
                  {selected.investigationResult.prompt_injection_detected && (
                    <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs">
                      Security Alert: Prompt-injection pattern detected & neutralized in untrusted telemetry.
                    </div>
                  )}

                  <div>
                    <h3 className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                      Observed Facts
                    </h3>
                    <ul className="mt-1.5 space-y-1.5">
                      {selected.investigationResult.observed_facts.map((f, i) => (
                        <li
                          key={i}
                          className="bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-2 text-xs text-slate-200"
                        >
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-[11px] uppercase tracking-wider text-sky-400 font-semibold">
                      Root-Cause Hypotheses (Evidence-Backed)
                    </h3>
                    <div className="space-y-2.5 mt-1.5">
                      {selected.investigationResult.hypotheses.map((h, i) => {
                        const pct = Math.round(h.confidence * 100);
                        return (
                          <div
                            key={i}
                            className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 text-xs space-y-2"
                          >
                            <div className="font-medium text-slate-100">{h.hypothesis}</div>
                            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-sky-500 to-emerald-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                              <span>Confidence: {pct}%</span>
                              <span className="font-mono text-[11px] text-sky-300">
                                Evidence: {h.supporting_evidence_ids.join(', ') || 'none'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
                      Missing Evidence
                    </h3>
                    <ul className="list-disc pl-5 mt-1 space-y-1 text-xs text-slate-400">
                      {selected.investigationResult.missing_evidence.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="flex items-center gap-1.5 text-purple-300">
                      <GitFork className="w-3.5 h-3.5" />
                      Neo4j Paths: {selected.investigationResult.graph_evidence?.length ?? 0} | Qdrant Runbooks:{' '}
                      {selected.investigationResult.vector_evidence?.length ?? 0}
                    </span>
                    <span className="font-mono">
                      LLM: {selected.investigationResult.llm_usage?.provider} ({selected.investigationResult.llm_usage?.latency_ms} ms)
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-8 text-center">
                  No investigation run yet. Click "Run LangGraph Investigation".
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
