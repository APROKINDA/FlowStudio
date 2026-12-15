export interface PeerCursor {
  userId: string;
  name: string;
  color: string;
  line: number;
  column: number;
}

export interface RoomState {
  roomId: string;
  code: string;
  activeTab: "2d" | "3d";
  peers: Record<string, PeerCursor>;
}

type ClientMessage =
  | { type: "join"; userId: string; name: string; color: string; line?: number; column?: number }
  | { type: "code_update"; userId: string; code: string }
  | { type: "cursor_move"; userId: string; line: number; column: number }
  | { type: "tab_change"; userId: string; activeTab: "2d" | "3d" };

export interface Env {
  FLOW_ROOMS: DurableObjectNamespace;
}

export class FlowMultiplayerRoom implements DurableObject {
  private state: DurableObjectState;
  private sockets = new Map<WebSocket, string>();
  private code = "";
  private activeTab: "2d" | "3d" = "2d";
  private peers = new Map<string, PeerCursor>();

  constructor(state: DurableObjectState, _env: Env) {
    this.state = state;
    this.state.blockConcurrencyWhile(async () => {
      const savedCode = await this.state.storage.get<string>("code");
      const savedTab = await this.state.storage.get<"2d" | "3d">("activeTab");
      if (typeof savedCode === "string") this.code = savedCode;
      if (savedTab === "2d" || savedTab === "3d") this.activeTab = savedTab;
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = url.searchParams.get("roomId") || "default";

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response(JSON.stringify(this.snapshot(roomId)), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    server.addEventListener("message", async (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ClientMessage;
        await this.handleMessage(roomId, server, msg);
      } catch {
        // Ignore malformed frames
      }
    });

    const cleanup = () => {
      const userId = this.sockets.get(server);
      this.sockets.delete(server);
      if (userId) {
        this.peers.delete(userId);
        this.broadcast(roomId, { type: "presence", state: this.snapshot(roomId) });
      }
    };

    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }

  private async handleMessage(roomId: string, ws: WebSocket, msg: ClientMessage): Promise<void> {
    if (msg.type === "join") {
      this.sockets.set(ws, msg.userId);
      this.peers.set(msg.userId, {
        userId: msg.userId,
        name: msg.name,
        color: msg.color,
        line: msg.line ?? 1,
        column: msg.column ?? 1,
      });
      ws.send(JSON.stringify({ type: "sync", state: this.snapshot(roomId) }));
      this.broadcast(roomId, { type: "presence", state: this.snapshot(roomId) });
      return;
    }

    if (msg.type === "code_update") {
      this.code = msg.code;
      await this.state.storage.put("code", this.code);
      this.broadcast(roomId, { type: "code_update", userId: msg.userId, code: this.code }, ws);
      return;
    }

    if (msg.type === "cursor_move") {
      const peer = this.peers.get(msg.userId);
      if (peer) {
        peer.line = Math.max(1, msg.line);
        peer.column = Math.max(1, msg.column);
        this.peers.set(msg.userId, peer);
        this.broadcast(roomId, {
          type: "cursor_move",
          userId: msg.userId,
          line: peer.line,
          column: peer.column,
          peers: Object.fromEntries(this.peers.entries()),
        });
      }
      return;
    }

    if (msg.type === "tab_change") {
      this.activeTab = msg.activeTab;
      await this.state.storage.put("activeTab", this.activeTab);
      this.broadcast(roomId, { type: "tab_change", activeTab: this.activeTab });
    }
  }

  private snapshot(roomId: string): RoomState {
    return {
      roomId,
      code: this.code,
      activeTab: this.activeTab,
      peers: Object.fromEntries(this.peers.entries()),
    };
  }

  private broadcast(roomId: string, payload: unknown, exclude?: WebSocket): void {
    void roomId;
    const raw = JSON.stringify(payload);
    for (const [sock] of this.sockets) {
      if (sock !== exclude) {
        try {
          sock.send(raw);
        } catch {
          // Socket closed
        }
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Upgrade, Connection",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (url.pathname === "/room" && request.method === "POST") {
      const roomId = Math.random().toString(36).slice(2, 8).toUpperCase();
      return new Response(JSON.stringify({ roomId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const match = url.pathname.match(/^\/room\/([A-Za-z0-9_-]+)\/ws$/);
    if (match) {
      const roomId = match[1];
      const id = env.FLOW_ROOMS.idFromName(roomId);
      const stub = env.FLOW_ROOMS.get(id);
      const targetUrl = new URL(request.url);
      targetUrl.searchParams.set("roomId", roomId);
      return stub.fetch(new Request(targetUrl.toString(), request));
    }

    return new Response("Flow Multiplayer Worker Online", { headers: corsHeaders });
  },
};
