import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlowDiagnostic, runFlow } from "../../../packages/flow-core/src/flow-core";

interface PeerCursor {
  userId: string;
  name: string;
  color: string;
  line: number;
  column: number;
}
interface AssetItem {
  id: string;
  name: string;
  folder: "Scripts" | "2D Sprites" | "3D Models" | "Audio";
  snippet: string;
}

const DEFAULT_FLOW_CODE = `// Flow Engine multiplayer room script
Int playerX=120
Int playerY=90
Str heroName=adam
list str items[sword,shield,potion]
Say("Hero: " + heroName)
Say("First item: " + items[0])
Say("Pos X: " + playerX)`;

const INITIAL_ASSETS: AssetItem[] = [
  { id: "1", name: "Main.flow", folder: "Scripts", snippet: 'Say("Running Main.flow")' },
  { id: "2", name: "Player2D.png", folder: "2D Sprites", snippet: "Int playerX=160\nInt playerY=110" },
  { id: "3", name: "Arena3D.glb", folder: "3D Models", snippet: 'Say("3D Arena loaded")' },
  { id: "4", name: "Jump.wav", folder: "Audio", snippet: 'Say("Playing Jump.wav")' },
];
const PEER_COLORS = ["#38bdf8", "#a855f7", "#f59e0b", "#10b981", "#ec4899"];

export default function FlowEngineApp() {
  const [code, setCode] = useState(DEFAULT_FLOW_CODE);
  const [viewportTab, setViewportTab] = useState<"2d" | "3d">("2d");
  const [mobilePanel, setMobilePanel] = useState<"viewport" | "code" | "assets" | "console">("viewport");
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" ? window.innerWidth <= 900 : false);
  const [selectedFolder, setSelectedFolder] = useState<AssetItem["folder"]>("Scripts");
  const [output, setOutput] = useState<string[]>([]);
  const [diagnostics, setDiagnostics] = useState<FlowDiagnostic[]>([]);
  const [workerUrl, setWorkerUrl] = useState("https://flow-multiplayer.your-subdomain.workers.dev");
  const [roomId, setRoomId] = useState("ROOM01");
  const [playerName, setPlayerName] = useState("adam");
  const [connected, setConnected] = useState(false);
  const [activeLine, setActiveLine] = useState(1);
  const [activeCol, setActiveCol] = useState(1);
  const [peers, setPeers] = useState<Record<string, PeerCursor>>({});
  const wsRef = useRef<WebSocket | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const userIdRef = useRef("user-" + Math.random().toString(36).slice(2, 7));
  const colorRef = useRef(PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => () => wsRef.current?.close(), []);

  const lines = useMemo(() => code.split("\n"), [code]);
  const errorMap = useMemo(() => {
    const map = new Map<number, FlowDiagnostic>();
    for (const d of diagnostics) map.set(d.line, d);
    return map;
  }, [diagnostics]);

  useEffect(() => {
    const canvas = canvas2dRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const xMatch = code.match(/\bplayerX\s*=\s*(\d+)/);
    const yMatch = code.match(/\bplayerY\s*=\s*(\d+)/);
    const px = xMatch ? Math.min(canvas.width - 24, Math.max(24, Number(xMatch[1]))) : 120;
    const py = yMatch ? Math.min(canvas.height - 24, Math.max(24, Number(yMatch[1]))) : 90;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#1e293b";
    for (let gx = 0; gx < canvas.width; gx += 32) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); ctx.stroke();
    }
    for (let gy = 0; gy < canvas.height; gy += 32) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
    }
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(px - 16, py - 16, 32, 32);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "12px monospace";
    ctx.fillText(`Player (${px}, ${py})`, px - 36, py - 22);
  }, [code, viewportTab]);

  function handleRun() {
    const res = runFlow(code, { onAsk: (prompt) => window.prompt(prompt) ?? "" });
    setOutput(res.output);
    setDiagnostics(res.diagnostics);
    if (isMobile && res.diagnostics.length > 0) setMobilePanel("console");
  }

  function updateCursorFromTextarea() {
    const el = textareaRef.current;
    if (!el) return;
    const before = code.slice(0, el.selectionStart ?? 0);
    const split = before.split("\n");
    const line = split.length;
    const column = split[split.length - 1].length + 1;
    setActiveLine(line);
    setActiveCol(column);
    const peer = { userId: userIdRef.current, name: playerName, color: colorRef.current, line, column };
    setPeers((prev) => ({ ...prev, [userIdRef.current]: peer }));
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "cursor_move", userId: userIdRef.current, line, column }));
    }
  }

  function handleCodeChange(nextCode: string) {
    setCode(nextCode);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "code_update", userId: userIdRef.current, code: nextCode }));
    }
  }

  function connectToRoom(targetRoom = roomId) {
    wsRef.current?.close();
    const wsBase = workerUrl.replace(/^http/, "ws").replace(/\/$/, "");
    const ws = new WebSocket(`${wsBase}/room/${encodeURIComponent(targetRoom)}/ws`);
    wsRef.current = ws;
    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({ type: "join", userId: userIdRef.current, name: playerName, color: colorRef.current, line: activeLine, column: activeCol }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === "sync" && msg.state) {
          if (typeof msg.state.code === "string" && msg.state.code.length) setCode(msg.state.code);
          if (msg.state.activeTab === "2d" || msg.state.activeTab === "3d") setViewportTab(msg.state.activeTab);
          if (msg.state.peers) setPeers(msg.state.peers);
        } else if (msg.type === "code_update" && msg.userId !== userIdRef.current) {
          setCode(msg.code);
        } else if ((msg.type === "cursor_move" || msg.type === "presence") && msg.peers) {
          setPeers(msg.peers);
        } else if (msg.type === "presence" && msg.state?.peers) {
          setPeers(msg.state.peers);
        } else if (msg.type === "tab_change") {
          setViewportTab(msg.activeTab);
        }
      } catch { /* Ignore malformed server messages. */ }
    };
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setConnected(false);
  }

  async function createRoom() {
    try {
      const base = workerUrl.replace(/\/$/, "");
      const res = await fetch(`${base}/room`, { method: "POST" });
      if (!res.ok) throw new Error("Room creation failed");
      const data = await res.json() as { roomId: string };
      setRoomId(data.roomId);
      connectToRoom(data.roomId);
    } catch {
      setConnected(false);
      setOutput(["Could not create a room. Check the Worker URL and deployment."]);
    }
  }

  function changeTab(tab: "2d" | "3d") {
    setViewportTab(tab);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "tab_change", userId: userIdRef.current, activeTab: tab }));
    }
  }

  function insertAssetSnippet(snippet: string) {
    handleCodeChange(`${code}\n${snippet}`);
    if (isMobile) setMobilePanel("code");
  }

  const peerList = Object.values(peers);

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh", background: "#0b1120", color: "#e2e8f0", fontFamily: "sans-serif" }}>
      <header style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", padding: "8px 12px", background: "#1e293b", borderBottom: "1px solid #334155" }}>
        <div><strong>Flow Engine</strong><div style={{ fontSize: 12, color: "#94a3b8" }}>{connected ? `Room ${roomId} • Live` : `Room ${roomId}`}</div></div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} placeholder="Your name" aria-label="Your name" style={inputStyle(90)} />
          <input value={roomId} onChange={(e) => setRoomId(e.target.value.toUpperCase())} placeholder="Room ID" aria-label="Room ID" style={inputStyle(84)} />
          <input value={workerUrl} onChange={(e) => setWorkerUrl(e.target.value)} placeholder="Worker URL" aria-label="Worker URL" style={inputStyle(190)} />
          <button onClick={createRoom} style={buttonStyle("#0284c7")}>Create Room</button>
          <button onClick={() => connectToRoom()} style={buttonStyle("#475569")}>Join</button>
          <button onClick={handleRun} style={buttonStyle("#16a34a")}>▶ Run Flow</button>
        </div>
      </header>

      <main style={{ flex: 1, display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1.2fr 1fr", gap: 10, padding: 10 }}>
        {(!isMobile || mobilePanel !== "code") && <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(!isMobile || mobilePanel === "viewport") && <div style={panelStyle}>
            <div style={panelHeader}>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => changeTab("2d")} style={buttonStyle(viewportTab === "2d" ? "#38bdf8" : "#334155")}>2D Tab</button>
                <button onClick={() => changeTab("3d")} style={buttonStyle(viewportTab === "3d" ? "#38bdf8" : "#334155")}>3D Tab</button>
              </div><span>Scene Viewport</span>
            </div>
            {viewportTab === "2d" ? <div style={{ padding: 10, display: "flex", justifyContent: "center" }}><canvas ref={canvas2dRef} width={440} height={210} style={{ maxWidth: "100%", borderRadius: 6, border: "1px solid #1e293b" }} /></div> :
              <div style={{ height: 230, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "radial-gradient(circle at top, #1e293b, #090d16)" }}>
                <div style={{ width: 76, height: 76, border: "2px solid #38bdf8", transform: "rotate(18deg) skewX(12deg)", background: "rgba(56, 189, 248, 0.15)", marginBottom: 12 }} />
                <div>3D World Space (Cube / Camera / Lighting)</div><small style={{ color: "#64748b" }}>Three.js renderer not connected yet</small>
              </div>}
          </div>}

          {(!isMobile || mobilePanel === "assets") && <div style={{ ...panelStyle, padding: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}><strong>Assets</strong>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {(["Scripts", "2D Sprites", "3D Models", "Audio"] as const).map((f) => <button key={f} onClick={() => setSelectedFolder(f)} style={buttonStyle(selectedFolder === f ? "#334155" : "transparent")}>{f}</button>)}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 8 }}>
              {INITIAL_ASSETS.filter((a) => a.folder === selectedFolder).map((asset) => <button key={asset.id} onClick={() => insertAssetSnippet(asset.snippet)} style={{ ...buttonStyle("#1e293b"), textAlign: "left" }}>📄 {asset.name}<div style={{ fontSize: 10, color: "#94a3b8" }}>Tap to insert</div></button>)}
            </div>
          </div>}

          {(!isMobile || mobilePanel === "console") && <div style={{ ...panelStyle, padding: 10, minHeight: 110 }}>
            <strong>Console</strong>
            {diagnostics.map((d, i) => <div key={i} style={{ color: "#f87171", fontFamily: "monospace", fontSize: 13 }}>Error line {d.line} ... {d.message}</div>)}
            {output.map((line, i) => <div key={i} style={{ color: "#86efac", fontFamily: "monospace", fontSize: 13 }}>{line}</div>)}
            {!diagnostics.length && !output.length && <div style={{ color: "#64748b", fontSize: 12 }}>Press Run Flow to execute your script.</div>}
          </div>}
        </section>}

        {(!isMobile || mobilePanel === "code") && <section style={{ ...panelStyle, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ ...panelHeader, fontSize: 12 }}><span>Flow Script Editor • Ln {activeLine}, Col {activeCol}</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{peerList.map((p) => <span key={p.userId} style={{ padding: "2px 6px", borderRadius: 4, background: "#0f172a", border: `1px solid ${p.color}`, color: p.color }}>{p.name} (L{p.line})</span>)}</div>
          </div>
          <div style={{ position: "relative", flex: 1, minHeight: 360 }}>
            <div aria-hidden="true" style={{ position: "absolute", inset: 0, padding: "10px 10px 10px 42px", pointerEvents: "none", whiteSpace: "pre", fontFamily: "monospace", fontSize: 14, lineHeight: "22px", overflow: "hidden" }}>
              {lines.map((lineText, idx) => {
                const lineNo = idx + 1;
                const diag = errorMap.get(lineNo);
                const linePeers = peerList.filter((p) => p.userId !== userIdRef.current && p.line === lineNo);
                return <div key={lineNo} style={{ position: "relative", height: 22 }}>
                  <span style={{ color: "transparent", textDecoration: diag ? "wavy underline #ef4444" : "none", textDecorationThickness: "2px" }}>{lineText || " "}</span>
                  {diag && <span style={{ marginLeft: 8, fontSize: 11, color: "#fca5a5" }}>{diag.message}</span>}
                  {linePeers.map((p) => <span key={p.userId} style={{ position: "absolute", left: `${(p.column - 1) * 8.4}px`, top: 0, borderLeft: `2px solid ${p.color}`, color: p.color, fontSize: 10, paddingLeft: 3 }}>{p.name}</span>)}
                </div>;
              })}
            </div>
            <textarea ref={textareaRef} value={code} onChange={(e) => handleCodeChange(e.target.value)} onClick={updateCursorFromTextarea} onKeyUp={updateCursorFromTextarea} spellCheck={false} aria-label="Flow code editor"
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", boxSizing: "border-box", padding: "10px 10px 10px 42px", background: "transparent", color: "#f8fafc", caretColor: "#38bdf8", border: "none", outline: "none", resize: "none", fontFamily: "monospace", fontSize: 14, lineHeight: "22px" }} />
          </div>
        </section>}
      </main>

      {isMobile && <nav style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", borderTop: "1px solid #334155", background: "#1e293b" }}>
        {([["viewport", "2D/3D"], ["code", "Code"], ["assets", "Assets"], ["console", "Console"]] as const).map(([key, label]) =>
          <button key={key} onClick={() => setMobilePanel(key)} style={{ ...buttonStyle(mobilePanel === key ? "#0f172a" : "transparent"), padding: 10, color: mobilePanel === key ? "#38bdf8" : "#cbd5e1" }}>{label}</button>)}
      </nav>}
    </div>
  );
}

const panelStyle: React.CSSProperties = { border: "1px solid #334155", borderRadius: 8, background: "#0f172a", overflow: "hidden" };
const panelHeader: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 10px", background: "#1e293b", borderBottom: "1px solid #334155" };
function buttonStyle(background: string): React.CSSProperties {
  return { padding: "5px 10px", borderRadius: 6, border: "1px solid #475569", background, color: "#fff", cursor: "pointer", fontSize: 12 };
}
function inputStyle(width: number): React.CSSProperties {
  return { width, padding: "4px 8px", borderRadius: 6, border: "1px solid #475569", background: "#0f172a", color: "#fff", fontSize: 12 };
}
