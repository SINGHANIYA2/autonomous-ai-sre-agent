import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Clock, ExternalLink, RefreshCw, ScrollText, Server } from 'lucide-react';
import { sreApi } from '../services/api';
import { GrafanaTimeSeriesPanel } from '../components/GrafanaTimeSeriesPanel';

const TIME_RANGES = [
  { label: 'Last 15m', seconds: 900 },
  { label: 'Last 30m', seconds: 1800 },
  { label: 'Last 1h', seconds: 3600 },
];

export function MetricsLogsPage() {
  const appsQ = useQuery({ queryKey: ['applications'], queryFn: sreApi.listApplications });
  const apps = appsQ.data?.applications ?? [];
  const [selectedAppId, setSelectedAppId] = useState('');
  const [lookbackSeconds, setLookbackSeconds] = useState(900);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [logQuery, setLogQuery] = useState('{job=~".+"}');
  const [appliedLogQuery, setAppliedLogQuery] = useState('{job=~".+"}');

  useEffect(() => {
    if (!selectedAppId && apps.length > 0) {
      setSelectedAppId(apps[0].id);
    }
  }, [apps, selectedAppId]);

  const telQ = useQuery({
    queryKey: ['app-telemetry', selectedAppId, appliedLogQuery, lookbackSeconds],
    queryFn: () => sreApi.getApplicationTelemetry(selectedAppId, appliedLogQuery, lookbackSeconds),
    enabled: Boolean(selectedAppId),
    refetchInterval: autoRefresh ? 15000 : false,
  });

  const data = telQ.data;
  const serviceEntries = Object.entries(data?.services ?? {});
  const routes = data?.routes ?? [];
  const maxRouteReqs = Math.max(1, ...routes.map((r) => r.total_requests));
  const maxRouteLatency = Math.max(1, ...routes.map((r) => r.p95_latency_ms));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Route Metrics & Live Logs</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Visualizes Prometheus route-level metrics, health checks, and Loki logs for the selected application.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm"
            value={selectedAppId}
            onChange={(e) => setSelectedAppId(e.target.value)}
          >
            {apps.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center rounded-xl bg-slate-900 border border-slate-800 p-0.5 text-xs">
            <Clock className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1" />
            {TIME_RANGES.map((tr) => (
              <button
                key={tr.seconds}
                onClick={() => setLookbackSeconds(tr.seconds)}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition ${
                  lookbackSeconds === tr.seconds
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tr.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-2 rounded-xl border text-xs font-mono transition ${
              autoRefresh
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            Auto: {autoRefresh ? '15s' : 'Off'}
          </button>

          <button
            onClick={() => telQ.refetch()}
            disabled={!selectedAppId || telQ.isFetching}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${telQ.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <a
            href="http://localhost:3001"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs font-medium text-sky-300 transition"
          >
            Open Grafana (:3001)
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {data?.errors && data.errors.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs space-y-1">
          <div className="font-semibold">Some telemetry integrations returned errors:</div>
          {data.errors.map((err, i) => (
            <div key={i} className="font-mono">{err}</div>
          ))}
        </div>
      )}

      {/* Grafana-Style Time-Series Dashboard Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <GrafanaTimeSeriesPanel
          title="HTTP Request Rate"
          subtitle="Throughput per service"
          unit="req/s"
          series={data?.timeseries?.request_rate ?? {}}
        />
        <GrafanaTimeSeriesPanel
          title="p95 Response Latency"
          subtitle="95th percentile request duration"
          unit="ms"
          series={data?.timeseries?.p95_latency_ms ?? {}}
          threshold={500}
          thresholdLabel="Warn 500ms"
        />
        <GrafanaTimeSeriesPanel
          title="5xx Error Rate"
          subtitle="Server error percentage"
          unit="%"
          series={data?.timeseries?.error_rate_pct ?? {}}
          threshold={5}
          thresholdLabel="Alert 5%"
        />
      </div>

      {/* Service Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {serviceEntries.length === 0 ? (
          <div className="sm:col-span-2 lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-400">
            No Prometheus service metrics found for this application. Add a PROMETHEUS integration on the Applications page.
          </div>
        ) : (
          serviceEntries.map(([svc, metrics]) => {
            const healthy = (metrics.health_status ?? 1) === 1;
            const errPct = ((metrics.http_5xx_rate ?? 0) * 100).toFixed(2);
            const p95 = (metrics.p95_latency_ms ?? 0).toFixed(1);
            return (
              <div
                key={svc}
                className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-white truncate">{svc}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono ${
                      healthy
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {healthy ? 'HEALTHY' : 'DOWN'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-slate-950/70 rounded-lg p-2 border border-slate-800/70">
                    <div className="text-[10px] text-slate-400">p95 Latency</div>
                    <div className="font-mono font-bold text-sky-300 mt-0.5">{p95} ms</div>
                  </div>
                  <div className="bg-slate-950/70 rounded-lg p-2 border border-slate-800/70">
                    <div className="text-[10px] text-slate-400">5xx Error Rate</div>
                    <div className="font-mono font-bold text-amber-300 mt-0.5">{errPct}%</div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Route-Level Metrics Visualization */}
      <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            Route-Level HTTP Metrics (Prometheus)
          </h2>
          <span className="text-xs text-slate-400 font-mono">{routes.length} route(s)</span>
        </div>

        {routes.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No route metrics recorded yet. Send traffic to your service endpoints (e.g. /products, /orders) and refresh.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Route Path</th>
                  <th className="px-4 py-3">Traffic Volume</th>
                  <th className="px-4 py-3">5xx Errors</th>
                  <th className="px-4 py-3">p95 Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {routes.map((r) => {
                  const barPct = Math.max(4, Math.round((r.total_requests / maxRouteReqs) * 100));
                  return (
                    <tr key={`${r.service}:${r.path}`} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-medium text-slate-200">{r.service}</td>
                      <td className="px-4 py-3 font-mono text-sky-300">{r.path}</td>
                      <td className="px-4 py-3 w-64">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                            <div
                              className="h-full bg-gradient-to-r from-emerald-500 to-sky-400"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-slate-300 w-10 text-right">
                            {Math.round(r.total_requests)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <span className={r.errors_5xx > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                          {Math.round(r.errors_5xx)}
                        </span>
                      </td>
                      <td className="px-4 py-3 w-48">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                            <div
                              className={`h-full ${
                                r.p95_latency_ms > 500 ? 'bg-rose-500' : 'bg-amber-400'
                              }`}
                              style={{
                                width: `${Math.max(4, Math.round((r.p95_latency_ms / maxRouteLatency) * 100))}%`,
                              }}
                            />
                          </div>
                          <span className="font-mono text-amber-300 w-16 text-right">
                            {r.p95_latency_ms} ms
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Health Checks & Loki Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-400" />
            Health-Check Endpoints
          </h2>
          {(data?.health_checks ?? []).length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No HEALTH_CHECK integrations configured.</p>
          ) : (
            <div className="space-y-2.5">
              {data?.health_checks.map((hc, i) => (
                <div
                  key={i}
                  className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">{hc.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono ${
                        hc.healthy ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      HTTP {hc.status_code}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono truncate">{hc.url}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-amber-400" />
              Application Logs (Loki)
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedLogQuery(logQuery);
              }}
              className="flex gap-2"
            >
              <input
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200 w-56"
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder='{job=~".+"}'
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold"
              >
                Query
              </button>
            </form>
          </div>

          {(data?.logs ?? []).length === 0 ? (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500">
              No Loki logs returned. Ensure a LOKI integration (http://localhost:3100) is added to this application and receiving logs.
            </div>
          ) : (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-72 overflow-y-auto space-y-1.5 font-mono text-[11px]">
              {data?.logs.map((entry, idx) => (
                <div key={idx} className="border-b border-slate-900 pb-1 text-slate-300 break-all">
                  <span className="text-emerald-400 mr-2">
                    [{entry.labels?.service || entry.labels?.job || 'log'}]
                  </span>
                  <span>{entry.line}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
