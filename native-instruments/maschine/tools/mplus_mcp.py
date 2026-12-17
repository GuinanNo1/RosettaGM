#!/usr/bin/env python3
"""Talks to the MCP server of a Maschine+ (system 2.4.0+, Settings > SYSTEM > ADVANCED > MCP Server ON).

Run it on a computer on the same network as the Maschine+ (Ian's Mac). Uses only the Python standard library.
On macOS run it with /usr/bin/python3 (Apple's Python is allowed on the local network by default).

  mplus_mcp.py ping                        is the server there?
  mplus_mcp.py dump <out.json>             every tool with its argument schema (send this file to Claude)
  mplus_mcp.py tools [filter]              list tool names
  mplus_mcp.py schema <tool>               one tool's arguments
  mplus_mcp.py call <tool> ['<json>']      call one tool, print the text result
  mplus_mcp.py screenshot <file.png>       picture of both displays

MASCHINE_MCP=http://<host or ip>:3019/mcp overrides the address (default http://maschine-plus.local:3019/mcp).
Written for RosettaGM (MPL-2.0). Protocol: MCP streamable HTTP (JSON-RPC 2.0 over POST, session header).
"""
import atexit, base64, json, os, sys, urllib.error, urllib.request

URL = os.environ.get("MASCHINE_MCP", "http://maschine-plus.local:3019/mcp")
_session = None
_next_id = 0


@atexit.register
def _close():
    # The server keeps a session 30 min after its last request; end ours politely.
    if _session:
        try:
            urllib.request.urlopen(urllib.request.Request(URL, method="DELETE",
                                                          headers={"Mcp-Session-Id": _session}), timeout=5)
        except Exception:
            pass


def rpc(method, params=None, notify=False):
    global _session, _next_id
    body = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        body["params"] = params
    if not notify:
        _next_id += 1
        body["id"] = _next_id
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if _session:
        headers["Mcp-Session-Id"] = _session
    req = urllib.request.Request(URL, json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=660) as res:
            _session = res.headers.get("Mcp-Session-Id") or _session
            text = res.read().decode("utf-8", "replace")
    except (urllib.error.URLError, OSError) as err:
        hint = ""
        if sys.platform == "darwin" and "No route to host" in str(err):
            hint = (" macOS may be keeping this app off the local network: run the script with /usr/bin/python3, or"
                    " allow Terminal in System Settings > Privacy & Security > Local Network.")
        sys.exit(f"No answer from {URL} ({err}). Is MCP Server ON in Settings > SYSTEM > ADVANCED?{hint}")
    if notify or not text.strip():
        return None
    if text.lstrip().startswith("{"):
        msg = json.loads(text)
    else:  # server-sent events: take the data line that answers our id
        msg = None
        for line in text.splitlines():
            if line.startswith("data:"):
                cand = json.loads(line[5:])
                if cand.get("id") == body.get("id"):
                    msg = cand
        if msg is None:
            sys.exit("No response in: " + text[:300])
    if "error" in msg:
        sys.exit(f"MCP error: {msg['error']}")
    return msg["result"]


def connect():
    info = rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {},
                              "clientInfo": {"name": "rosettagm", "version": "0.1"}})
    rpc("notifications/initialized", notify=True)
    return info


def call(tool, args=None, check=True):
    """Returns (texts, images). Exits on a tool error unless check is False."""
    res = rpc("tools/call", {"name": tool, "arguments": args or {}})
    texts = [c["text"] for c in res.get("content", []) if c.get("type") == "text"]
    images = [base64.b64decode(c["data"]) for c in res.get("content", []) if c.get("type") == "image"]
    if res.get("isError") and check:
        sys.exit(f"Tool error in {tool}: " + "\n".join(texts))
    return texts, images


def call_json(tool, args=None):
    """Calls a tool and parses its first text block as JSON when it is JSON."""
    texts, _ = call(tool, args)
    try:
        return json.loads(texts[0]) if texts else None
    except ValueError:
        return texts[0]


def list_tools():
    tools, cursor = [], None
    while True:
        res = rpc("tools/list", {"cursor": cursor} if cursor else {})
        tools += res.get("tools", [])
        cursor = res.get("nextCursor")
        if not cursor:
            return tools


def main():
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    info = connect()
    if a[0] == "ping":
        print("OK:", json.dumps(info.get("serverInfo", {})))
    elif a[0] == "dump" and len(a) > 1:
        tools = list_tools()
        out = {"server": info.get("serverInfo", {}), "url": URL, "tools": tools}
        try:
            out["app_info"] = call_json("get_app_info")
        except SystemExit:
            pass
        with open(a[1], "w") as f:
            json.dump(out, f, indent=1)
        print(f"{len(tools)} tools written to {a[1]}")
    elif a[0] == "tools":
        for t in list_tools():
            if len(a) < 2 or a[1].lower() in t["name"].lower():
                print(f"{t['name']}: {t.get('description', '')[:120]}")
    elif a[0] == "schema" and len(a) > 1:
        t = next((t for t in list_tools() if t["name"] == a[1]), None)
        if not t:
            sys.exit("No tool " + a[1])
        print(json.dumps(t, indent=1))
    elif a[0] == "call" and len(a) > 1:
        texts, images = call(a[1], json.loads(a[2]) if len(a) > 2 else None)
        print("\n".join(texts) + (f"\n({len(images)} image(s))" if images else ""))
    elif a[0] == "screenshot" and len(a) > 1:
        texts, images = call("get_hardware_screenshot")
        if not images:
            sys.exit("No image: " + "\n".join(texts))
        with open(a[1], "wb") as f:
            f.write(images[0])
        print("saved", a[1])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
