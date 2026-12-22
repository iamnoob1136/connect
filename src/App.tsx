import { useCallback, useMemo, useRef, useState } from "react";
import {
  Background, Controls, MiniMap, ReactFlow, addEdge, useEdgesState, useNodesState,
  type Connection, type Edge, type Node, type ReactFlowInstance,
} from "@xyflow/react";
import { Download, FileJson, Github, GitBranch, LayoutGrid, Plus, Sparkles, Upload, Workflow } from "lucide-react";

type DiagramFile = {
  schemaVersion: "1.0";
  id: string;
  title: string;
  diagramType: "flowchart" | "knowledge-graph";
  graph: { nodes: Node[]; edges: Edge[] };
  layout: { mode: "automatic" | "manual" | "hybrid"; direction: "DOWN" | "RIGHT" };
  viewport?: { x: number; y: number; zoom: number };
};

const initialNodes: Node[] = [
  { id: "root", type: "input", position: { x: 300, y: 40 }, data: { label: "Visual knowledge workspace" }, style: { background: "#293b68", color: "#f4f6ff", border: "1px solid #6684d8", borderRadius: 12, padding: 14, width: 220, fontWeight: 650 } },
  { id: "flow", position: { x: 70, y: 210 }, data: { label: "Flowcharts\nProcesses and decisions" }, style: { background: "#203b37", color: "#d8fff1", border: "1px solid #4e9a82", borderRadius: 12, padding: 14, width: 190, whiteSpace: "pre-line" } },
  { id: "graph", position: { x: 370, y: 210 }, data: { label: "Knowledge graphs\nConcepts and relationships" }, style: { background: "#33294b", color: "#f1e5ff", border: "1px solid #9671c8", borderRadius: 12, padding: 14, width: 210, whiteSpace: "pre-line" } },
  { id: "json", position: { x: 220, y: 390 }, data: { label: "Portable JSON\nImport · export · version" }, style: { background: "#3b3323", color: "#fff0d0", border: "1px solid #b18b4d", borderRadius: 12, padding: 14, width: 210, whiteSpace: "pre-line" } },
];
const initialEdges: Edge[] = [
  { id: "e-root-flow", source: "root", target: "flow", label: "creates", animated: true },
  { id: "e-root-graph", source: "root", target: "graph", label: "creates", animated: true },
  { id: "e-flow-json", source: "flow", target: "json", label: "saved as" },
  { id: "e-graph-json", source: "graph", target: "json", label: "saved as" },
];

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [title, setTitle] = useState("My first Connect diagram");
  const [diagramType, setDiagramType] = useState<DiagramFile["diagramType"]>("knowledge-graph");
  const [layoutMode, setLayoutMode] = useState<DiagramFile["layout"]["mode"]>("hybrid");
  const [command, setCommand] = useState("");
  const [notice, setNotice] = useState("Local workspace ready");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const flowRef = useRef<ReactFlowInstance<Node, Edge> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fileData = useMemo<DiagramFile>(() => ({
    schemaVersion: "1.0",
    id: "connect-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    title,
    diagramType,
    graph: { nodes, edges },
    layout: { mode: layoutMode, direction: "DOWN" },
    viewport: flowRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 },
  }), [title, diagramType, layoutMode, nodes, edges]);

  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge({ ...connection, animated: false }, current));
    setNotice("Connection added · local changes pending export");
  }, [setEdges]);

  const addNode = () => {
    const id = "node-" + crypto.randomUUID().slice(0, 8);
    const position = flowRef.current?.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }) ?? { x: 250, y: 250 };
    setNodes((current) => [...current, { id, position, data: { label: "New concept" }, style: { background: "#26334a", color: "#f1f5ff", border: "1px solid #6079ad", borderRadius: 12, padding: 14, minWidth: 150 } }]);
    setSelectedNode(id);
    setNotice("Node added");
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileData.id + ".json";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("JSON exported");
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as DiagramFile;
      if (parsed.schemaVersion !== "1.0" || !Array.isArray(parsed.graph?.nodes) || !Array.isArray(parsed.graph?.edges)) {
        throw new Error("Unsupported or invalid Connect diagram JSON");
      }
      const ids = new Set(parsed.graph.nodes.map((node) => node.id));
      if (parsed.graph.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))) {
        throw new Error("One or more edges reference missing nodes");
      }
      setNodes(parsed.graph.nodes);
      setEdges(parsed.graph.edges);
      setTitle(parsed.title || "Imported diagram");
      setDiagramType(parsed.diagramType || "knowledge-graph");
      setLayoutMode(parsed.layout?.mode || "hybrid");
      setNotice("Imported " + file.name);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not import this file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const runCommand = () => {
    if (!command.trim()) return;
    setNotice("AI generation is the next milestone. Your command is ready to connect to an AI provider.");
  };

  const selected = nodes.find((node) => node.id === selectedNode);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><Workflow size={19} /></div><div><strong>connect</strong><span>VISUAL KNOWLEDGE WORKSPACE</span></div></div>
        <div className="top-actions">
          <span className="save-state"><i /> {notice}</span>
          <a className="icon-button" href="https://github.com/iamnoob1136/connect" target="_blank" rel="noreferrer" title="Open GitHub repository"><Github size={17} /></a>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar left-sidebar">
          <div className="section-label">WORKSPACE</div>
          <button className="side-link active"><LayoutGrid size={16} /> Canvas</button>
          <button className="side-link" onClick={() => setNotice("Diagram library will arrive with GitHub sync.")}><GitBranch size={16} /> My diagrams</button>
          <div className="sidebar-divider" />
          <div className="section-label">CURRENT DIAGRAM</div>
          <label className="field-label" htmlFor="diagram-title">Title</label>
          <input id="diagram-title" className="text-field" value={title} onChange={(event) => setTitle(event.target.value)} />
          <label className="field-label" htmlFor="diagram-type">Diagram type</label>
          <select id="diagram-type" className="text-field" value={diagramType} onChange={(event) => setDiagramType(event.target.value as DiagramFile["diagramType"])}>
            <option value="knowledge-graph">Knowledge graph</option><option value="flowchart">Flowchart</option>
          </select>
          <label className="field-label" htmlFor="layout-mode">Layout mode</label>
          <select id="layout-mode" className="text-field" value={layoutMode} onChange={(event) => setLayoutMode(event.target.value as DiagramFile["layout"]["mode"])}>
            <option value="automatic">Automatic</option><option value="manual">Manual</option><option value="hybrid">Hybrid</option>
          </select>
          <div className="sidebar-divider" />
          <button className="side-link" onClick={addNode}><Plus size={16} /> Add node</button>
          <button className="side-link" onClick={() => fileInputRef.current?.click()}><Upload size={16} /> Import JSON</button>
          <button className="side-link" onClick={exportJson}><Download size={16} /> Export JSON</button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          <div className="sidebar-foot"><span className="tiny-dot" /> Local-first preview</div>
        </aside>

        <section className="canvas-column">
          <div className="canvas-toolbar"><div><span className="eyebrow">EDITOR / CANVAS</span><h1>{title}</h1></div><button className="primary-button" onClick={addNode}><Plus size={16} /> Add node</button></div>
          <div className="canvas-wrap">
            <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onInit={(instance) => { flowRef.current = instance; }} onNodeClick={(_, node) => setSelectedNode(node.id)} onPaneClick={() => setSelectedNode(null)} fitView proOptions={{ hideAttribution: true }}>
              <Background color="#333b4b" gap={22} size={1} />
              <MiniMap pannable zoomable nodeColor={(node) => node.id === "root" ? "#7189d8" : "#4f8b7c"} />
              <Controls />
            </ReactFlow>
          </div>
          <div className="canvas-footer"><span>{nodes.length} nodes</span><span>{edges.length} connections</span><span>Drag nodes · Connect handles · Scroll to zoom</span></div>
        </section>

        <aside className="sidebar right-sidebar">
          <div className="assistant-heading"><div className="assistant-icon"><Sparkles size={17} /></div><div><strong>Connect AI</strong><span>COMMAND STUDIO</span></div></div>
          <p className="helper-copy">Describe a diagram or tell me how to change the selected concept. AI generation will be connected in the next stage.</p>
          <label className="field-label" htmlFor="command">YOUR COMMAND</label>
          <textarea id="command" className="command-box" value={command} onChange={(event) => setCommand(event.target.value)} placeholder="Create a flowchart showing..." />
          <button className="primary-button full-button" onClick={runCommand}><Sparkles size={16} /> Generate / update</button>
          <div className="sidebar-divider" />
          <div className="section-label">SELECTION</div>
          {selected ? <div className="selection-card"><span className="field-label">NODE ID · {selected.id}</span><strong>{String(selected.data.label ?? "Untitled")}</strong><p>Selected on canvas. Direct node editing is coming next.</p></div> : <p className="helper-copy">Select a node on the canvas to inspect it here.</p>}
          <div className="sidebar-divider" />
          <div className="section-label">SYNC</div>
          <div className="sync-card"><Github size={17} /><div><strong>GitHub sync</strong><span>Not connected yet</span></div><span className="sync-pill">STAGE 4</span></div>
          <p className="sync-note">Your diagrams can be exported as portable JSON now. GitHub authentication will be added before enabling automatic commits.</p>
        </aside>
      </section>
    </main>
  );
}
