import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Radar, ShieldAlert } from 'lucide-react';
import { sreApi } from '../services/api';

const PRESETS = [
  { label: 'Prometheus (:9090)', name: 'local-prometheus', type: 'PROMETHEUS', url: 'http://localhost:9090' },
  { label: 'Loki (:3100)', name: 'local-loki', type: 'LOKI', url: 'http://localhost:3100' },
  { label: 'Tempo (:3200)', name: 'local-tempo', type: 'TEMPO', url: 'http://localhost:3200' },
  { label: 'Product Health (:5002)', name: 'sample-product-health', type: 'HEALTH_CHECK', url: 'http://localhost:5002/health' },
];

export function ApplicationsPage() {
  const qc = useQueryClient();
  const appsQ = useQuery({ queryKey: ['applications'], queryFn: sreApi.listApplications });

  const [name, setName] = useState('');
  const [ownerTeam, setOwnerTeam] = useState('platform-sre');
  const [repoUrl, setRepoUrl] = useState('');
  const [repoDrafts, setRepoDrafts] = useState<Record<string, string>>({});
  const [intAppId, setIntAppId] = useState('');
  const [intName, setIntName] = useState('');
  const [intType, setIntType] = useState('PROMETHEUS');
  const [intUrl, setIntUrl] = useState('');
  const [detectingAppId, setDetectingAppId] = useState<string | null>(null);
  const [validatingIntId, setValidatingIntId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  const createApp = useMutation({
    mutationFn: () =>
      sreApi.createApplication({
        name,
        environment: 'demo',
        ownerTeam,
        repoUrl: repoUrl.trim() || undefined,
      }),
    onSuccess: () => {
      setName('');
      setRepoUrl('');
      setMsg({ text: 'Application registered successfully.' });
      qc.invalidateQueries({ queryKey: ['applications'] });
    },
    onError: (err) => setMsg({ text: err instanceof Error ? err.message : 'Failed', error: true }),
  });

  const saveRepoMut = useMutation({
    mutationFn: ({ appId, url }: { appId: string; url: string }) =>
      sreApi.updateApplicationRepo(appId, url.trim()),
    onSuccess: (res) => {
      setMsg({
        text: res.application.repoUrl
          ? `Read-only GitHub repository saved for ${res.application.name}.`
          : `Repository URL cleared for ${res.application.name}.`,
      });
      qc.invalidateQueries({ queryKey: ['applications'] });
    },
    onError: (err) => setMsg({ text: err instanceof Error ? err.message : 'Failed to save repo URL', error: true }),
  });

  const addIntegration = useMutation({
    mutationFn: () =>
      sreApi.createIntegration(intAppId, { name: intName, type: intType, endpointUrl: intUrl }),
    onSuccess: () => {
      setIntName('');
      setIntUrl('');
      setMsg({ text: 'Read-only integration added and SSRF-validated.' });
      qc.invalidateQueries({ queryKey: ['applications'] });
    },
    onError: (err) => setMsg({ text: err instanceof Error ? err.message : 'Failed', error: true }),
  });

  const validateInt = useMutation({
    mutationFn: (id: string) => {
      setValidatingIntId(id);
      return sreApi.validateIntegration(id);
    },
    onSettled: () => setValidatingIntId(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['applications'] }),
  });

  const detectMut = useMutation({
    mutationFn: ({ appId }: { appId: string; appName: string }) => {
      setDetectingAppId(appId);
      return sreApi.detectIncidents(appId);
    },
    onSettled: () => setDetectingAppId(null),
    onSuccess: (res, vars) => {
      setMsg({
        text: `[${vars.appName}] Detection ran on [${res.checkedServices.join(', ')}]: ${res.findingsCount} finding(s).`,
      });
      qc.invalidateQueries({ queryKey: ['incidents'] });
    },
    onError: (err) => setMsg({ text: err instanceof Error ? err.message : 'Detection failed', error: true }),
  });

  const apps = appsQ.data?.applications ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Applications & Read-Only Integrations</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Connect existing Prometheus, Loki, Tempo, and /health endpoints (strictly read-only & SSRF-protected).
        </p>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
            msg.error
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
          }`}
        >
          {msg.error && <ShieldAlert className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3.5">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-400" />
            Register Application
          </h2>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Application Name</label>
            <input
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
              placeholder="e.g. billing-service"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Owner Team</label>
            <input
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
              placeholder="platform-sre"
              value={ownerTeam}
              onChange={(e) => setOwnerTeam(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              GitHub Repository URL <span className="text-slate-500">(optional, read-only for GraphRAG)</span>
            </label>
            <input
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
              placeholder="https://github.com/owner/repo"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
            />
          </div>
          <button
            onClick={() => createApp.mutate()}
            disabled={!name.trim() || createApp.isPending}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold transition disabled:opacity-50"
          >
            Register App
          </button>
        </div>

        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3.5">
          <h2 className="font-semibold text-sm">Add Existing Telemetry Integration</h2>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setIntName(p.name);
                  setIntType(p.type);
                  setIntUrl(p.url);
                  if (!intAppId && apps.length > 0) setIntAppId(apps[0].id);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-sky-500/50 text-[11px] text-slate-300 transition"
              >
                + {p.label}
              </button>
            ))}
          </div>

          <select
            className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            value={intAppId}
            onChange={(e) => setIntAppId(e.target.value)}
          >
            <option value="">Select Application...</option>
            {apps.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <input
              className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              placeholder="Integration Name"
              value={intName}
              onChange={(e) => setIntName(e.target.value)}
            />
            <select
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              value={intType}
              onChange={(e) => setIntType(e.target.value)}
            >
              <option value="PROMETHEUS">PROMETHEUS</option>
              <option value="LOKI">LOKI</option>
              <option value="TEMPO">TEMPO</option>
              <option value="HEALTH_CHECK">HEALTH_CHECK</option>
            </select>
          </div>

          <input
            className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            placeholder="Endpoint URL (SSRF-validated)"
            value={intUrl}
            onChange={(e) => setIntUrl(e.target.value)}
          />
          <button
            onClick={() => addIntegration.mutate()}
            disabled={!intAppId || !intName || !intUrl || addIntegration.isPending}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold transition disabled:opacity-50"
          >
            Add Integration
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {apps.map((app) => (
          <div key={app.id} className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-lg text-white">{app.name}</h3>
                <div className="text-xs text-slate-400">
                  Team: <span className="text-slate-300">{app.ownerTeam}</span> | Env:{' '}
                  <span className="text-slate-300">{app.environment}</span>
                </div>
              </div>
              <button
                onClick={() => detectMut.mutate({ appId: app.id, appName: app.name })}
                disabled={detectingAppId === app.id}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold transition disabled:opacity-50"
              >
                <Radar className={`w-4 h-4 ${detectingAppId === app.id ? 'animate-spin' : ''}`} />
                {detectingAppId === app.id ? 'Scanning...' : 'Run Detection Now'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 bg-slate-950/60 px-3.5 py-2 rounded-xl border border-slate-800/80 text-xs">
              <span className="text-slate-400 shrink-0">Read-Only Repo:</span>
              <input
                className="flex-1 min-w-[220px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 focus:border-emerald-500 focus:outline-none"
                placeholder="https://github.com/owner/repo"
                value={repoDrafts[app.id] ?? app.repoUrl ?? ''}
                onChange={(e) => setRepoDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))}
              />
              <button
                onClick={() =>
                  saveRepoMut.mutate({
                    appId: app.id,
                    url: repoDrafts[app.id] ?? app.repoUrl ?? '',
                  })
                }
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition"
              >
                Save Repo
              </button>
            </div>

            <div className="space-y-2">
              {app.integrations.map((int) => (
                <div
                  key={int.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/80 px-4 py-2.5 rounded-xl border border-slate-800/80 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        int.status === 'CONNECTED'
                          ? 'bg-emerald-400'
                          : int.status === 'FAILED'
                            ? 'bg-rose-400'
                            : 'bg-amber-400'
                      }`}
                    />
                    <span className="font-semibold text-slate-200">{int.name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                      {int.type}
                    </span>
                    <span className="text-slate-400 font-mono">{int.endpointUrl}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] ${
                        int.status === 'CONNECTED'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : int.status === 'FAILED'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {int.status}
                    </span>
                    <button
                      onClick={() => validateInt.mutate(int.id)}
                      disabled={validatingIntId === int.id}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition disabled:opacity-50"
                    >
                      {validatingIntId === int.id ? 'Validating...' : 'Validate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
