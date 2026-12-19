import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { sreApi } from '../services/api';
import { GraphNode } from '../types/api';

const TYPE_COLORS: Record<string, { fill: string; stroke: string; badge: string }> = {
  Application: { fill: '#064e3b', stroke: '#10b981', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  Service: { fill: '#0c4a6e', stroke: '#38bdf8', badge: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  Database: { fill: '#3b0764', stroke: '#c084fc', badge: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  Container: { fill: '#1e293b', stroke: '#94a3b8', badge: 'bg-slate-700/60 text-slate-200 border-slate-600' },
  Deployment: { fill: '#1e1b4b', stroke: '#818cf8', badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
  Incident: { fill: '#7f1d1d', stroke: '#f87171', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
  Error: { fill: '#78350f', stroke: '#fbbf24', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  RootCause: { fill: '#701a75', stroke: '#e879f9', badge: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30' },
  Resolution: { fill: '#14532d', stroke: '#4ade80', badge: 'bg-green-500/20 text-green-300 border-green-500/30' },
  MetricRef: { fill: '#164e63', stroke: '#22d3ee', badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  TraceRef: { fill: '#312e81', stroke: '#a5b4fc', badge: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/30' },
  Model: { fill: '#4c1d95', stroke: '#a78bfa', badge: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
  SocketEvent: { fill: '#831843', stroke: '#f472b6', badge: 'bg-pink-500/20 text-pink-300 border-pink-500/30' },
};

const LAYER_ORDER = [
  'Application',
  'Service',
  'SocketEvent',
  'Model',
  'Database',
  'Container',
  'Deployment',
  'Incident',
  'Error',
  'MetricRef',
  'TraceRef',
  'RootCause',
  'Resolution',
];

export function GraphRagPage() {
  const qc = useQueryClient();
  const appsQ = useQuery({ queryKey: ['applications'], queryFn: sreApi.listApplications });
  const apps = appsQ.data?.applications ?? [];
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [queryText, setQueryText] = useState('sample-product PostgreSQL connection pool exhausted');
  const [queryMode, setQueryMode] = useState<'hybrid' | 'graph_only' | 'vector_only'>('hybrid');
  const [srcName, setSrcName] = useState('');
  const [srcType, setSrcType] = useState<'Service' | 'Database' | 'Container' | 'Deployment'>('Service');
  const [relType, setRelType] = useState<'CONNECTS_TO' | 'DEPENDS_ON' | 'DEPLOYED_TO'>('CONNECTS_TO');
  const [dstName, setDstName] = useState('');
  const [dstType, setDstType] = useState<'Service' | 'Database' | 'Container' | 'Deployment'>('Database');

  useEffect(() => {
    if (!selectedAppId && apps.length > 0) {
      setSelectedAppId(apps[0].id);
    }
  }, [apps, selectedAppId]);

  const graphQ = useQuery({
    queryKey: ['app-graph', selectedAppId],
    queryFn: () => sreApi.getApplicationGraph(selectedAppId),
    enabled: Boolean(selectedAppId),
  });

  const seedMut = useMutation({
    mutationFn: () => sreApi.seedApplicationGraph(selectedAppId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['app-graph', selectedAppId] }),
  });

  const queryMut = useMutation({
    mutationFn: () =>
      sreApi.queryApplicationGraph(selectedAppId, {
        query: queryText,
        mode: queryMode,
      }),
  });

  const addEdgeMut = useMutation({
    mutationFn: () =>
      sreApi.addApplicationGraphEdge(selectedAppId, {
        sourceName: srcName.trim(),
        sourceType: srcType,
        relationship: relType,
        targetName: dstName.trim(),
        targetType: dstType,
      }),
    onSuccess: () => {
      setSrcName('');
      setDstName('');
      qc.invalidateQueries({ queryKey: ['app-graph', selectedAppId] });
    },
  });

  const positioned = useMemo(() => {
    const nodes = graphQ.data?.nodes ?? [];
    const edges = graphQ.data?.edges ?? [];
    const grouped: Record<string, GraphNode[]> = {};
    for (const n of nodes) {
      const t = n.type || 'Other';
      grouped[t] = grouped[t] ?? [];
      grouped[t].push(n);
    }

    const activeLayers = LAYER_ORDER.filter((t) => grouped[t]?.length).concat(
      Object.keys(grouped).filter((t) => !LAYER_ORDER.includes(t))
    );

    const coords = new Map<string, { x: number; y: number; node: GraphNode }>();
    const maxNodesInLayer = Math.max(1, ...activeLayers.map((l) => grouped[l]?.length ?? 1));
    const width = Math.max(820, maxNodesInLayer * 185);
    const height = Math.max(520, activeLayers.length * 125 + 60);

    activeLayers.forEach((layer, rowIdx) => {
      const rowNodes = grouped[layer] ?? [];
      const y = 65 + rowIdx * ((height - 130) / Math.max(1, activeLayers.length - 1));
      rowNodes.forEach((node, colIdx) => {
        const x = ((colIdx + 1) * width) / (rowNodes.length + 1);
        coords.set(node.id, { x, y, node });
      });
    });

    return { coords, edges, width, height };
  }, [graphQ.data]);

  const nodeCount = graphQ.data?.nodes.length ?? 0;
  const edgeCount = graphQ.data?.edges.length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">GraphRAG Knowledge Graph</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Tenant-isolated Neo4j service/incident topology paired with Qdrant semantic runbook retrieval.
          </p>
        </div>

        <div className="flex items-center gap-2">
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
          <button
            onClick={() => seedMut.mutate()}
            disabled={!selectedAppId || seedMut.isPending}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${seedMut.isPending ? 'animate-spin' : ''}`} />
            {seedMut.isPending ? 'Seeding...' : 'Seed / Refresh'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {Object.entries(TYPE_COLORS).map(([type, style]) => (
          <span key={type} className={`px-2 py-0.5 rounded-md border text-[11px] font-mono ${style.badge}`}>
            {type}
          </span>
        ))}
        <span className="ml-auto text-xs text-slate-400 font-mono">
          {nodeCount} nodes · {edgeCount} edges
        </span>
      </div>

      <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5 text-emerald-400" />
          Connect Application Modules, APIs & Databases (Explicit Architecture)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="flex-1 min-w-[140px] px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
            placeholder="Source (e.g. nextjs-frontend)"
            value={srcName}
            onChange={(e) => setSrcName(e.target.value)}
          />
          <select
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
            value={srcType}
            onChange={(e) => setSrcType(e.target.value as typeof srcType)}
          >
            <option value="Service">Service</option>
            <option value="Database">Database</option>
            <option value="Container">Container</option>
            <option value="Deployment">Deployment</option>
          </select>
          <select
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-sky-300"
            value={relType}
            onChange={(e) => setRelType(e.target.value as typeof relType)}
          >
            <option value="CONNECTS_TO">CONNECTS_TO</option>
            <option value="DEPENDS_ON">DEPENDS_ON</option>
            <option value="DEPLOYED_TO">DEPLOYED_TO</option>
          </select>
          <input
            className="flex-1 min-w-[140px] px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
            placeholder="Target (e.g. mongodb)"
            value={dstName}
            onChange={(e) => setDstName(e.target.value)}
          />
          <select
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
            value={dstType}
            onChange={(e) => setDstType(e.target.value as typeof dstType)}
          >
            <option value="Database">Database</option>
            <option value="Service">Service</option>
            <option value="Container">Container</option>
            <option value="Deployment">Deployment</option>
          </select>
          <button
            onClick={() => addEdgeMut.mutate()}
            disabled={!selectedAppId || !srcName.trim() || !dstName.trim() || addEdgeMut.isPending}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold disabled:opacity-50"
          >
            {addEdgeMut.isPending ? 'Adding...' : 'Add Connection'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3 bg-slate-900/90 border border-slate-800/80 rounded-2xl p-3 overflow-x-auto">
          {nodeCount === 0 ? (
            <div className="h-96 flex flex-col items-center justify-center text-slate-400 text-sm gap-3">
              <p>No Neo4j graph nodes found for this application yet.</p>
              <button
                onClick={() => seedMut.mutate()}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                Seed Sample GraphRAG Topology
              </button>
            </div>
          ) : (
            <svg
              width={positioned.width}
              height={positioned.height}
              className="bg-slate-950 rounded-xl border border-slate-800"
            >
              <defs>
                <pattern id="dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                  <circle cx="1.5" cy="1.5" r="1" fill="#1e293b" />
                </pattern>
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="10"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
                </marker>
              </defs>
              <rect width={positioned.width} height={positioned.height} fill="url(#dot-grid)" />

              {positioned.edges.map((edge, idx) => {
                const src = positioned.coords.get(edge.source);
                const dst = positioned.coords.get(edge.target);
                if (!src || !dst) return null;
                const mx = (src.x + dst.x) / 2;
                const my = (src.y + dst.y) / 2;
                return (
                  <g key={idx}>
                    <path
                      d={`M ${src.x} ${src.y} Q ${mx + 22} ${my} ${dst.x} ${dst.y}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="1.4"
                      markerEnd="url(#arrow)"
                    />
                    <text
                      x={mx + 14}
                      y={my}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="9"
                      fontFamily="monospace"
                    >
                      {edge.type}
                    </text>
                  </g>
                );
              })}

              {Array.from(positioned.coords.values()).map(({ x, y, node }) => {
                const style = TYPE_COLORS[node.type] ?? { fill: '#1e293b', stroke: '#64748b' };
                const isSelected = selectedNode?.id === node.id;
                const shortLabel = node.label.length > 20 ? `${node.label.slice(0, 18)}..` : node.label;
                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedNode(node)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x - 74}
                      y={y - 22}
                      width={148}
                      height={44}
                      rx={10}
                      fill={style.fill}
                      stroke={isSelected ? '#ffffff' : style.stroke}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <text
                      x={x}
                      y={y - 4}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="8.5"
                      fontFamily="monospace"
                    >
                      {node.type.toUpperCase()}
                    </text>
                    <text
                      x={x}
                      y={y + 11}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="10.5"
                      fontWeight="600"
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-4 space-y-3">
          <h2 className="font-semibold text-sm">Node Inspector</h2>
          {!selectedNode ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Click any entity card in the graph to inspect its Neo4j properties, tenant scope, and timestamps.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              <span className="inline-block px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono">
                {selectedNode.type}
              </span>
              <div className="font-semibold text-slate-100 text-sm">{selectedNode.label}</div>
              <pre className="bg-slate-950 p-3 rounded-xl border border-slate-800 overflow-x-auto text-[11px] text-slate-300">
                {JSON.stringify(selectedNode.properties, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>

      <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3.5">
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Search className="w-4 h-4 text-sky-400" />
          Hybrid GraphRAG Retrieval Explorer (Neo4j + Qdrant)
        </h2>
        <div className="flex flex-wrap gap-2">
          <input
            className="flex-1 min-w-[260px] px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
          />
          <select
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            value={queryMode}
            onChange={(e) => setQueryMode(e.target.value as 'hybrid' | 'graph_only' | 'vector_only')}
          >
            <option value="hybrid">hybrid (Neo4j + Qdrant)</option>
            <option value="graph_only">graph_only (Neo4j)</option>
            <option value="vector_only">vector_only (Qdrant)</option>
          </select>
          <button
            onClick={() => queryMut.mutate()}
            disabled={!selectedAppId || queryMut.isPending}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold transition"
          >
            {queryMut.isPending ? 'Querying...' : 'Run GraphRAG Query'}
          </button>
        </div>

        {queryMut.data && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {queryMut.data.merged_evidence.map((item) => (
              <div
                key={item.id}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{item.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded font-mono shrink-0 ${
                      item.source_type === 'graph'
                        ? 'bg-purple-500/20 text-purple-300'
                        : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {item.source_type.toUpperCase()} ({item.score})
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">{item.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
