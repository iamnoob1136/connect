import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, Controls, Handle, MiniMap, MarkerType, Position, ReactFlow,
  addEdge, useEdgesState, useNodesState,
  type Connection, type Edge, type Node, type NodeProps, type ReactFlowInstance,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import {
  Check, ChevronLeft, ChevronRight, Download, FileJson, Focus,
  Github, LayoutGrid, Moon, Plus, RefreshCw, Search, Settings2,
  Sun, Trash2, Upload, Workflow, X, PanelLeftClose, PanelLeftOpen,
  PanelRightClose, PanelRightOpen, Maximize2, Keyboard, ImagePlus, Video,
} from "lucide-react";

type NodeMedia = { id: string; name: string; mimeType: string; size: number; kind: "image" | "video" };
type NodeData = { label: string; details?: string; category?: string; media?: NodeMedia[] };
type ConnectNode = Node<NodeData>;
type DiagramFile = {
  schemaVersion: "1.0";
  id: string;
  title: string;
  diagramType: "flowchart" | "knowledge-graph";
  graph: { nodes: ConnectNode[]; edges: Edge[] };
  layout: { mode: "automatic" | "manual" | "hybrid"; direction: "DOWN" | "RIGHT" };
  viewport?: { x: number; y: number; zoom: number };
  mediaAssets?: Array<{ id: string; dataUrl: string }>;
};
type Theme = "dark" | "light";
const STORAGE_KEY = "connect.workspace.v1";
const THEME_KEY = "connect.theme";
const MAX_PHOTOS_PER_NODE = 20;
const MAX_VIDEOS_PER_NODE = 4;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const elk = new ELK();

const MEDIA_DB_NAME = "connect-media";
const MEDIA_STORE_NAME = "assets";

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("This browser does not support local media storage."));
      return;
    }
    const request = window.indexedDB.open(MEDIA_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) db.createObjectStore(MEDIA_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open media storage."));
  });
}

async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(MEDIA_STORE_NAME, "readwrite");
    transaction.objectStore(MEDIA_STORE_NAME).put(blob, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save media."));
    transaction.onabort = () => reject(transaction.error || new Error("Media save was cancelled."));
  });
  db.close();
}

async function readMediaBlob(id: string): Promise<Blob | undefined> {
  const db = await openMediaDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction(MEDIA_STORE_NAME, "readonly").objectStore(MEDIA_STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error || new Error("Could not read media."));
  });
  db.close();
  return blob;
}

async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(MEDIA_STORE_NAME, "readwrite");
      transaction.objectStore(MEDIA_STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Could not remove media."));
    });
    db.close();
  } catch {
    // Removing a concept should still work if local media storage is unavailable.
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not package media for export."));
    reader.onerror = () => reject(reader.error || new Error("Could not read media for export."));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) throw new Error("A media attachment in this JSON file is invalid.");
  const mimeType = match[1] || "application/octet-stream";
  const body = match[3] || "";
  if (match[2]) {
    const binary = atob(body);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return new Blob([buffer], { type: mimeType });
  }
  return new Blob([decodeURIComponent(body)], { type: mimeType });
}


const categoryClass = (category?: string) =>
  (category || "concept").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function KnowledgeNode({ data, selected }: NodeProps<ConnectNode>) {
  const [previews, setPreviews] = useState<Array<{ id: string; url: string; kind: "image" | "video" }>>([]);

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    const load = async () => {
      const next = await Promise.all((data.media || []).map(async (media) => {
        try {
          const blob = await readMediaBlob(media.id);
          if (!blob) return null;
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          return { id: media.id, url, kind: media.kind };
        } catch {
          return null;
        }
      }));
      if (cancelled) {
        createdUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      setPreviews(next.filter((item): item is { id: string; url: string; kind: "image" | "video" } => item !== null));
    };
    void load();
    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [data.media]);

  return (
    <div className={"knowledge-node " + categoryClass(data.category) + (selected ? " selected" : "")}>
      <Handle type="target" position={Position.Left} />
      <div className="knowledge-category">{data.category || "CONCEPT"}</div>
      <div className="knowledge-title">{data.label}</div>
      {data.details ? <div className="knowledge-details">{data.details}</div> : null}
      {previews.length > 0 ? (
        <div className="node-media-list nodrag nopan nowheel">
          {previews.slice(0, 2).map((media) => media.kind === "image"
            ? <img key={media.id} src={media.url} alt="" className="node-media-image" />
            : <video key={media.id} src={media.url} className="node-media-video" controls preload="metadata" playsInline />
          )}
          {previews.length > 2 ? <span className="node-media-more">+{previews.length - 2} more attachments</span> : null}
        </div>
      ) : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { knowledge: KnowledgeNode };

const initialNodes: ConnectNode[] = [
  { id: "root", type: "knowledge", position: { x: 260, y: 80 }, data: { label: "Your topic goes here", details: "Import a Connect JSON generated in ChatGPT. Your map will appear here, ready to explore and edit.", category: "Core" } },
  { id: "branch-a", type: "knowledge", position: { x: 650, y: -70 }, data: { label: "Key concepts", details: "The important ideas and terminology.", category: "Concepts" } },
  { id: "branch-b", type: "knowledge", position: { x: 650, y: 160 }, data: { label: "How it works", details: "Mechanisms, processes and relationships.", category: "Mechanism" } },
  { id: "branch-c", type: "knowledge", position: { x: 650, y: 390 }, data: { label: "Applications", details: "Clinical relevance, examples and outcomes.", category: "Applications" } },
];
const initialEdges: Edge[] = [
  { id: "e-root-a", source: "root", target: "branch-a", label: "includes", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
  { id: "e-root-b", source: "root", target: "branch-b", label: "explained by", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
  { id: "e-root-c", source: "root", target: "branch-c", label: "applied to", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
];

async function arrangeGraph(nodes: ConnectNode[], edges: Edge[]): Promise<ConnectNode[]> {
  if (nodes.length < 2) return nodes;
  const layout = await elk.layout({
    id: "connect-layout",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "46",
      "elk.layered.spacing.nodeNodeBetweenLayers": "82",
      "elk.layered.spacing.edgeNodeBetweenLayers": "28",
    },
    children: nodes.map((node) => ({ id: node.id, width: 250, height: node.data.media?.length ? 160 + Math.min(node.data.media.length, 2) * 140 : 142 })),
    edges: edges.map((edge, index) => ({
      id: edge.id || "edge-" + index,
      sources: [edge.source],
      targets: [edge.target],
    })),
  });
  const positions = new Map(
    (layout.children || []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }] as const)
  );
  return nodes.map((node) => ({ ...node, position: positions.get(node.id) || node.position }));
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<ConnectNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [title, setTitle] = useState("My first Connect diagram");
  const [diagramType, setDiagramType] = useState<DiagramFile["diagramType"]>("knowledge-graph");
  const [layoutMode, setLayoutMode] = useState<DiagramFile["layout"]["mode"]>("manual");
  const [notice, setNotice] = useState("Ready when you are");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });
  const [navOpen, setNavOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const flowRef = useRef<ReactFlowInstance<ConnectNode, Edge> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);

  const fileData = useMemo<DiagramFile>(() => ({
    schemaVersion: "1.0",
    id: "connect-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    title,
    diagramType,
    graph: { nodes, edges },
    layout: { mode: layoutMode, direction: "RIGHT" },
    viewport: flowRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 },
  }), [title, diagramType, layoutMode, nodes, edges]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as DiagramFile;
        if (parsed.schemaVersion === "1.0" && Array.isArray(parsed.graph?.nodes) && Array.isArray(parsed.graph?.edges)) {
          const ids = new Set(parsed.graph.nodes.map((node) => node.id));
          if (parsed.graph.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))) {
            setNodes(parsed.graph.nodes.map((node) => ({ ...node, type: "knowledge", data: { ...node.data, label: String(node.data?.label || "Untitled") } })));
            setEdges(parsed.graph.edges);
            setTitle(parsed.title || "Untitled diagram");
            setDiagramType(parsed.diagramType || "knowledge-graph");
            setLayoutMode(parsed.layout?.mode || "manual");
            setNotice("Restored your last workspace");
          }
        }
      }
    } catch {
      setNotice("Starting a fresh workspace");
    }
    setHydrated(true);
  }, [setNodes, setEdges]);

  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* Private browsing may block storage. */ }
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fileData));
      setNotice("Saved in this browser");
    } catch {
      setNotice("Browser storage is unavailable · export a backup");
    }
  }, [fileData, hydrated]);

  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge({
      ...connection,
      id: "edge-" + crypto.randomUUID().slice(0, 8),
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed },
    }, current));
    setNotice("Connection added");
  }, [setEdges]);

  const addNode = () => {
    const id = "node-" + crypto.randomUUID().slice(0, 8);
    const position = flowRef.current?.screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    }) ?? { x: 300, y: 250 };
    setNodes((current) => [...current, {
      id,
      type: "knowledge",
      position,
      data: { label: "New concept", details: "Add a short explanation here.", category: "Concept" },
    }]);
    setSelectedNode(id);
    setInspectorOpen(true);
    setNotice("Concept added");
  };

  const autoArrange = async () => {
    setNotice("Arranging your map…");
    try {
      setNodes(await arrangeGraph(nodes, edges));
      setLayoutMode("automatic");
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.2, duration: 450 }), 80);
      setNotice("Map arranged");
    } catch {
      setNotice("Could not arrange this diagram");
    }
  };

  const updateSelected = (field: "label" | "details" | "category", value: string) => {
    if (!selectedNode) return;
    setNodes((current) => current.map((node) => node.id === selectedNode
      ? { ...node, data: { ...node.data, [field]: value } }
      : node));
  };

  const deleteSelected = () => {
    if (!selectedNode) return;
    const nodeToDelete = nodes.find((node) => node.id === selectedNode);
    (nodeToDelete?.data.media || []).forEach((media) => void deleteMediaBlob(media.id));
    setNodes((current) => current.filter((node) => node.id !== selectedNode));
    setEdges((current) => current.filter((edge) => edge.source !== selectedNode && edge.target !== selectedNode));
    setSelectedNode(null);
    setNotice("Concept deleted");
  };

  const attachMedia = async (file: File | undefined, kind: "image" | "video") => {
    if (!file) return;
    if (!selectedNode) {
      setNotice("Select a concept before attaching media");
      return;
    }
    const allowed = kind === "image" ? file.type.startsWith("image/") : file.type.startsWith("video/");
    if (!allowed) {
      setNotice(kind === "image" ? "Choose an image file" : "Choose a video file");
      return;
    }
    const maxBytes = kind === "image" ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES;
    if (file.size > maxBytes) {
      setNotice(kind === "image" ? "Photos must be 10 MB or smaller" : "Videos must be 80 MB or smaller");
      return;
    }
    const currentNode = nodes.find((node) => node.id === selectedNode);
    const existingMedia = currentNode?.data.media || [];
    const kindCount = existingMedia.filter((media) => media.kind === kind).length;
    const kindLimit = kind === "image" ? MAX_PHOTOS_PER_NODE : MAX_VIDEOS_PER_NODE;
    if (kindCount >= kindLimit) {
      setNotice(kind === "image"
        ? "A concept can have up to 20 photos"
        : "A concept can have up to 4 videos");
      return;
    }
    const id = "media-" + crypto.randomUUID();
    try {
      await saveMediaBlob(id, file);
      const attachment: NodeMedia = { id, name: file.name, mimeType: file.type, size: file.size, kind };
      setNodes((current) => current.map((node) => node.id === selectedNode
        ? { ...node, data: { ...node.data, media: [...(node.data.media || []), attachment] } }
        : node));
      setNotice((kind === "image" ? "Photo" : "Video") + " attached to concept");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this attachment");
    } finally {
      if (kind === "image" && photoInputRef.current) photoInputRef.current.value = "";
      if (kind === "video" && videoInputRef.current) videoInputRef.current.value = "";
    }
  };

  const removeMedia = (mediaId: string) => {
    if (!selectedNode) return;
    setNodes((current) => current.map((node) => node.id === selectedNode
      ? { ...node, data: { ...node.data, media: (node.data.media || []).filter((media) => media.id !== mediaId) } }
      : node));
    void deleteMediaBlob(mediaId);
    setNotice("Attachment removed");
  };

  const exportJson = async () => {
    setNotice("Preparing diagram and media…");
    try {
      const mediaItems = fileData.graph.nodes.flatMap((node) => node.data.media || []);
      const mediaAssets: Array<{ id: string; dataUrl: string }> = [];
      for (const media of mediaItems) {
        const blob = await readMediaBlob(media.id);
        if (!blob) throw new Error("Missing attachment: " + media.name + ". Reattach it before exporting.");
        mediaAssets.push({ id: media.id, dataUrl: await blobToDataUrl(blob) });
      }
      const payload = { ...fileData, mediaAssets };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileData.id + ".json";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Diagram and " + mediaAssets.length + " attachments exported");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not export this diagram");
    }
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as DiagramFile;
      if (parsed.schemaVersion !== "1.0" || !Array.isArray(parsed.graph?.nodes) || !Array.isArray(parsed.graph?.edges)) {
        throw new Error("Unsupported or invalid Connect diagram JSON");
      }
      if (parsed.graph.nodes.length > 1000 || parsed.graph.edges.length > 3000) {
        throw new Error("This diagram is too large to import safely (limit: 1,000 concepts).");
      }
      const ids = new Set(parsed.graph.nodes.map((node) => node.id));
      if (
        parsed.graph.nodes.some((node) =>
          typeof node.id !== "string" ||
          !node.data ||
          typeof node.data !== "object" ||
          (node.data.media !== undefined && (
            !Array.isArray(node.data.media) ||
            node.data.media.filter((media) => media?.kind === "image").length > MAX_PHOTOS_PER_NODE ||
            node.data.media.filter((media) => media?.kind === "video").length > MAX_VIDEOS_PER_NODE ||
            node.data.media.some((media) =>
              !media ||
              typeof media.id !== "string" ||
              typeof media.name !== "string" ||
              typeof media.mimeType !== "string" ||
              (media.kind !== "image" && media.kind !== "video")
            )
          ))
        ) ||
        parsed.graph.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))
      ) {
        throw new Error("One or more concepts or connections are invalid");
      }
      if (parsed.mediaAssets !== undefined) {
        if (!Array.isArray(parsed.mediaAssets) || parsed.mediaAssets.length > 24000) {
          throw new Error("This JSON contains an invalid number of media attachments.");
        }
        for (const asset of parsed.mediaAssets) {
          if (!asset || typeof asset.id !== "string" || typeof asset.dataUrl !== "string") {
            throw new Error("A media attachment in this JSON file is invalid.");
          }
          await saveMediaBlob(asset.id, dataUrlToBlob(asset.dataUrl));
        }
      }
      setNodes(parsed.graph.nodes.map((node) => ({
        ...node,
        type: "knowledge",
        data: { ...node.data, label: String(node.data.label || "Untitled"), media: Array.isArray(node.data.media) ? node.data.media : [] },
      })));
      setEdges(parsed.graph.edges);
      setTitle(parsed.title || "Imported diagram");
      setDiagramType(parsed.diagramType || "knowledge-graph");
      setLayoutMode(parsed.layout?.mode || "manual");
      setSelectedNode(null);
      setInspectorOpen(true);
      setNotice("Imported " + file.name);
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.2, duration: 450 }), 80);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not import this file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openCommand = () => {
    setCommandQuery("");
    setCommandOpen(true);
    window.setTimeout(() => commandInputRef.current?.focus(), 40);
  };

  const runCommand = (action: string) => {
    setCommandOpen(false);
    if (action === "add") addNode();
    if (action === "import") fileInputRef.current?.click();
    if (action === "export") exportJson();
    if (action === "arrange") void autoArrange();
    if (action === "theme") setTheme((current) => current === "dark" ? "light" : "dark");
    if (action === "focus") setFocusMode((current) => !current);
    if (action === "inspector") setInspectorOpen((current) => !current);
    if (action === "navigation") setNavOpen((current) => !current);
    if (action.startsWith("node:")) {
      const id = action.slice(5);
      setSelectedNode(id);
      setInspectorOpen(true);
      const node = nodes.find((item) => item.id === id);
      if (node) window.setTimeout(() => flowRef.current?.fitView({ nodes: [node], padding: 0.55, duration: 400 }), 50);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openCommand();
        return;
      }
      if (commandOpen && event.key === "Enter") {
        if (filteredActions[0]) runCommand(filteredActions[0].id);
        else if (filteredNodes[0]) runCommand("node:" + filteredNodes[0].id);
        return;
      }
      if (event.key === "Escape") {
        setCommandOpen(false);
        return;
      }
      if (!typing && event.key.toLowerCase() === "n") {
        event.preventDefault();
        addNode();
      }
      if (!typing && (event.key === "Delete" || event.key === "Backspace") && selectedNode) {
        event.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const selected = nodes.find((node) => node.id === selectedNode);
  const normalizedQuery = commandQuery.trim().toLowerCase();
  const actions = [
    { id: "add", label: "Add a concept", hint: "Create a new node", icon: Plus, shortcut: "N" },
    { id: "import", label: "Import diagram JSON", hint: "Load a ChatGPT-generated map", icon: Upload, shortcut: "" },
    { id: "export", label: "Export diagram", hint: "Download a JSON backup", icon: Download, shortcut: "" },
    { id: "arrange", label: "Auto arrange canvas", hint: "Organise all concepts", icon: RefreshCw, shortcut: "" },
    { id: "theme", label: "Switch appearance", hint: "Toggle light and dark mode", icon: theme === "dark" ? Sun : Moon, shortcut: "" },
    { id: "focus", label: "Toggle focus mode", hint: "Give the canvas more space", icon: Focus, shortcut: "" },
    { id: "inspector", label: "Toggle concept inspector", hint: "Show or hide the right panel", icon: Settings2, shortcut: "" },
    { id: "navigation", label: "Toggle navigation", hint: "Show or hide the left panel", icon: LayoutGrid, shortcut: "" },
  ];
  const filteredActions = actions.filter((item) => (item.label + " " + item.hint).toLowerCase().includes(normalizedQuery));
  const filteredNodes = normalizedQuery
    ? nodes.filter((node) => (node.data.label + " " + (node.data.category || "") + " " + (node.data.details || "")).toLowerCase().includes(normalizedQuery)).slice(0, 6)
    : [];

  return (
    <main className="app-shell" data-theme={theme}>
      <header className="topbar">
        <div className="brand-group">
          <button className="icon-button panel-toggle" onClick={() => setNavOpen((value) => !value)} title={navOpen ? "Collapse navigation" : "Show navigation"} aria-label="Toggle navigation">
            {navOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <div className="brand">
            <div className="brand-mark"><Workflow size={19} /></div>
            <div><strong>connect<span className="brand-period">.</span></strong><span>YOUR KNOWLEDGE SPACE</span></div>
          </div>
        </div>
        <div className="topbar-center">
          <span className="topbar-divider" />
          <span className="topbar-document">{title}</span>
          <span className="save-state"><i />{notice}</span>
        </div>
        <div className="top-actions">
          <button className="command-trigger" onClick={openCommand}><Search size={14} /><span>Quick actions</span><kbd>⌘ K</kbd></button>
          <button className="icon-button" onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")} title="Switch appearance" aria-label="Switch appearance">
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button className="icon-button" onClick={() => setFocusMode((value) => !value)} title="Toggle focus mode" aria-label="Toggle focus mode"><Focus size={17} /></button>
          <button className="icon-button panel-toggle" onClick={() => setInspectorOpen((value) => !value)} title={inspectorOpen ? "Hide inspector" : "Show inspector"} aria-label="Toggle inspector">
            {inspectorOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
          </button>
          <a className="icon-button github-link" href="https://github.com/iamnoob1136/connect" target="_blank" rel="noreferrer" title="Open GitHub repository" aria-label="Open GitHub repository"><Github size={17} /></a>
        </div>
      </header>

      <section className={"workspace" + (!navOpen ? " nav-collapsed" : "") + (!inspectorOpen ? " inspector-closed" : "") + (focusMode ? " focus-mode" : "")}>
        <aside className={"sidebar left-sidebar" + (!navOpen ? " collapsed" : "")}>
          {navOpen ? (
            <>
              <div className="sidebar-topline"><span className="section-label">WORKSPACE</span><button className="subtle-icon" onClick={() => setNavOpen(false)} title="Collapse sidebar"><ChevronLeft size={15}/></button></div>
              <button className="side-link active"><LayoutGrid size={16} /> <span>Canvas</span><span className="nav-active-mark"/></button>
              <div className="sidebar-section">
                <div className="section-label">CURRENT MAP</div>
                <label className="field-label" htmlFor="diagram-title">Map name</label>
                <input id="diagram-title" className="text-field" value={title} onChange={(event) => setTitle(event.target.value)} />
                <label className="field-label" htmlFor="diagram-type">Map type</label>
                <select id="diagram-type" className="text-field" value={diagramType} onChange={(event) => setDiagramType(event.target.value as DiagramFile["diagramType"])}>
                  <option value="knowledge-graph">Knowledge graph</option>
                  <option value="flowchart">Flowchart</option>
                </select>
              </div>
              <div className="sidebar-section">
                <div className="section-label">TOOLS</div>
                <button className="side-link" onClick={addNode}><Plus size={16} /><span>Add concept</span><kbd>N</kbd></button>
                <button className="side-link" onClick={() => fileInputRef.current?.click()}><Upload size={16} /><span>Import JSON</span></button>
                <button className="side-link" onClick={exportJson}><Download size={16} /><span>Export JSON</span></button>
                <button className="side-link" onClick={() => void autoArrange()}><RefreshCw size={16} /><span>Auto arrange</span></button>
              </div>
              <div className="sidebar-tip">
                <div className="tip-icon"><FileJson size={16}/></div>
                <strong>From ChatGPT to canvas</strong>
                <p>Ask ChatGPT for a Connect JSON, then import it here. No API key required.</p>
                <button onClick={() => fileInputRef.current?.click()}>Import a map <ChevronRight size={13}/></button>
              </div>
              <div className="sidebar-foot"><span className="tiny-dot" /> Saved locally in this browser</div>
            </>
          ) : (
            <div className="collapsed-rail">
              <button className="rail-button active" title="Canvas"><LayoutGrid size={18}/></button>
              <button className="rail-button" title="Add concept" onClick={addNode}><Plus size={18}/></button>
              <button className="rail-button" title="Import JSON" onClick={() => fileInputRef.current?.click()}><Upload size={18}/></button>
              <button className="rail-button" title="Export JSON" onClick={exportJson}><Download size={18}/></button>
              <button className="rail-button rail-expand" title="Expand navigation" onClick={() => setNavOpen(true)}><PanelLeftOpen size={18}/></button>
            </div>
          )}
        </aside>

        <section className="canvas-column">
          <div className="canvas-toolbar">
            <div className="canvas-heading">
              <div className="breadcrumb"><span>Workspace</span><ChevronRight size={12}/><strong>{diagramType === "knowledge-graph" ? "Knowledge graph" : "Flowchart"}</strong></div>
              <h1>{title}</h1>
            </div>
            <div className="canvas-actions">
              <button className="toolbar-button" onClick={openCommand}><Search size={15}/><span>Find</span></button>
              <button className="toolbar-button" onClick={() => void autoArrange()}><RefreshCw size={15}/><span>Arrange</span></button>
              <button className="primary-button" onClick={addNode}><Plus size={16}/><span>Add concept</span></button>
              <button className="icon-button canvas-more" onClick={() => setFocusMode((value) => !value)} title="Toggle focus mode"><Maximize2 size={15}/></button>
            </div>
          </div>
          <div
            className="canvas-wrap"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files?.[0]; if (file && (file.name.endsWith(".json") || file.type === "application/json")) void importJson(file); }}
          >
            <div className="canvas-hint"><span className="hint-dot"/> Drop a Connect JSON anywhere on the canvas to import</div>
            <ReactFlow<ConnectNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onInit={(instance) => { flowRef.current = instance; }}
              onNodeClick={(_, node) => { setSelectedNode(node.id); setInspectorOpen(true); }}
              onPaneClick={() => setSelectedNode(null)}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              proOptions={{ hideAttribution: true }}
            >
              <Background color={theme === "dark" ? "#333b4b" : "#cbd1df"} gap={24} size={1} />
              <MiniMap pannable zoomable nodeColor={(node) => node.id === "root" ? "#788ff0" : "#68a99b"} />
              <Controls />
            </ReactFlow>
            {nodes.length === 0 ? (
              <div className="empty-canvas">
                <div className="empty-canvas-icon"><Workflow size={26}/></div>
                <h2>Your canvas is ready</h2>
                <p>Import a JSON diagram made in ChatGPT to start connecting ideas.</p>
                <button className="primary-button" onClick={() => fileInputRef.current?.click()}><Upload size={15}/> Import diagram JSON</button>
              </div>
            ) : null}
          </div>
          <div className="canvas-footer">
            <div className="footer-counts"><span><b>{nodes.length}</b> concepts</span><span><b>{edges.length}</b> connections</span></div>
            <span className="footer-tip"><Keyboard size={12}/> Press <kbd>N</kbd> to add · <kbd>⌘ K</kbd> for quick actions</span>
            <span className="footer-zoom">Canvas · {layoutMode}</span>
          </div>
        </section>

        {inspectorOpen ? (
          <aside className="sidebar right-sidebar">
            <div className="inspector-header">
              <div><span className="section-label">DETAILS</span><h2>{selected ? "Concept inspector" : "Your map"}</h2></div>
              <button className="subtle-icon" onClick={() => setInspectorOpen(false)} title="Close inspector"><X size={15}/></button>
            </div>
            {selected ? (
              <div className="inspector">
                <div className="selected-chip"><span className="selected-chip-dot"/>{selected.data.category || "Concept"}<span className="selected-node-id">{selected.id}</span></div>
                <label className="field-label" htmlFor="node-label">Concept name</label>
                <input id="node-label" className="text-field" value={selected.data.label} onChange={(event) => updateSelected("label", event.target.value)} />
                <label className="field-label" htmlFor="node-category">Category</label>
                <input id="node-category" className="text-field" value={selected.data.category || ""} onChange={(event) => updateSelected("category", event.target.value)} />
                <label className="field-label" htmlFor="node-details">Study notes</label>
                <textarea id="node-details" className="command-box node-notes" value={selected.data.details || ""} onChange={(event) => updateSelected("details", event.target.value)} placeholder="Write a useful explanation…" />
                <div className="media-editor">
                  <div className="media-editor-heading"><span className="field-label">MEDIA ATTACHMENTS</span><span className="media-limit">{(selected.data.media || []).length}/4</span></div>
                  {(selected.data.media || []).length > 0 ? (
                    <div className="media-attachment-list">
                      {(selected.data.media || []).map((media) => (
                        <div className="media-attachment-row" key={media.id}>
                          <span className="media-file-icon">{media.kind === "image" ? <ImagePlus size={14}/> : <Video size={14}/>}</span>
                          <span className="media-file-name" title={media.name}>{media.name}<small>{media.kind} · {(media.size / (1024 * 1024)).toFixed(1)} MB</small></span>
                          <button className="media-remove" onClick={() => removeMedia(media.id)} title="Remove attachment" aria-label={"Remove " + media.name}><X size={13}/></button>
                        </div>
                      ))}
                    </div>
                  ) : <p className="media-empty">Add a reference photo, clinical image, diagram or short video to this concept.</p>}
                  <div className="media-add-actions">
                    <button className="media-add-button" onClick={() => photoInputRef.current?.click()} disabled={(selected.data.media || []).filter((media) => media.kind === "image").length >= MAX_PHOTOS_PER_NODE}><ImagePlus size={14}/> Add photo ({(selected.data.media || []).filter((media) => media.kind === "image").length}/{MAX_PHOTOS_PER_NODE})</button>
                    <button className="media-add-button" onClick={() => videoInputRef.current?.click()} disabled={(selected.data.media || []).filter((media) => media.kind === "video").length >= MAX_VIDEOS_PER_NODE}><Video size={14}/> Add video ({(selected.data.media || []).filter((media) => media.kind === "video").length}/{MAX_VIDEOS_PER_NODE})</button>
                  </div>
                  <div className="media-size-note">Up to 20 photos (10 MB each) and 4 videos (80 MB each) per concept. Attachments are bundled in JSON exports.</div>
                </div>
                <div className="inspector-help">Changes are saved automatically in this browser.</div>
                <button className="danger-button" onClick={deleteSelected}><Trash2 size={14}/> Delete concept</button>
              </div>
            ) : (
              <div className="import-guide">
                <div className="import-guide-art"><FileJson size={25}/><span><Check size={12}/></span></div>
                <h3>Bring your ideas to life</h3>
                <p>ChatGPT creates the structure. Connect turns it into an interactive map you can explore, edit and keep.</p>
                <div className="guide-steps">
                  <div><span>01</span><p><b>Ask ChatGPT</b><small>Describe a topic or paste your notes.</small></p></div>
                  <div><span>02</span><p><b>Get your JSON</b><small>Download the Connect-compatible file.</small></p></div>
                  <div><span>03</span><p><b>Import your map</b><small>Drop it here or choose the file.</small></p></div>
                </div>
                <button className="primary-button full-button" onClick={() => fileInputRef.current?.click()}><Upload size={15}/> Import diagram JSON</button>
                <button className="text-action" onClick={() => setInspectorOpen(false)}>Give the canvas more room <ChevronRight size={13}/></button>
              </div>
            )}
          </aside>
        ) : null}
      </section>

      <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void importJson(event.target.files?.[0])}/>
      <input ref={photoInputRef} type="file" accept="image/*" hidden onChange={(event) => void attachMedia(event.target.files?.[0], "image")}/>
      <input ref={videoInputRef} type="file" accept="video/*" hidden onChange={(event) => void attachMedia(event.target.files?.[0], "video")}/>

      {commandOpen ? (
        <div className="command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}>
          <div className="command-modal" role="dialog" aria-modal="true" aria-label="Quick actions">
            <div className="command-search-row"><Search size={18}/><input ref={commandInputRef} value={commandQuery} onChange={(event) => setCommandQuery(event.target.value)} placeholder="Search actions or concepts…" /><kbd>ESC</kbd><button className="subtle-icon" onClick={() => setCommandOpen(false)} aria-label="Close"><X size={15}/></button></div>
            <div className="command-results">
              {filteredActions.length > 0 ? <div className="command-group-label">ACTIONS</div> : null}
              {filteredActions.map((item) => {
                const Icon = item.icon;
                return <button className="command-item" key={item.id} onClick={() => runCommand(item.id)}><span className="command-item-icon"><Icon size={16}/></span><span className="command-item-copy"><b>{item.label}</b><small>{item.hint}</small></span>{item.shortcut ? <kbd>{item.shortcut}</kbd> : null}</button>;
              })}
              {filteredNodes.length > 0 ? <div className="command-group-label">MATCHING CONCEPTS</div> : null}
              {filteredNodes.map((node) => <button className="command-item" key={node.id} onClick={() => runCommand("node:" + node.id)}><span className="command-item-icon concept-search-icon"><Workflow size={16}/></span><span className="command-item-copy"><b>{node.data.label}</b><small>{node.data.category || "Concept"} · {node.data.details || "No notes"}</small></span></button>)}
              {filteredActions.length === 0 && filteredNodes.length === 0 ? <div className="command-empty">No matching actions or concepts.</div> : null}
            </div>
            <div className="command-modal-footer"><span><kbd>↵</kbd> Select an action</span><span><kbd>ESC</kbd> Close</span></div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
