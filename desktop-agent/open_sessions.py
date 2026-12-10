"""List open client sessions, including user-visible progress text when enabled."""
import hashlib
import json
import os
import posixpath
import re
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlsplit

UUID = r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
CODEX = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
CLAUDE = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
ANTIGRAVITY = Path.home() / ".gemini/antigravity"
TAIL_SIZE = 512 * 1024
HISTORY_SIZE = 5
COMMENTARY_LIMIT = 3
COMMENTARY_UNITS = 320


def text(value, limit):
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def project_name(value):
    if isinstance(value, dict):
        value = value.get("uri") or value.get("workspaceUri") or value.get("path")
    if not isinstance(value, str) or not value.strip():
        return ""
    if value.startswith(("file:", "vscode-remote:")):
        try:
            uri = urlsplit(value)
            value = unquote(uri.path)
            if uri.scheme == "file" and uri.hostname and uri.hostname != "localhost":
                value = "//" + uri.hostname + value
        except ValueError:
            return ""
    value = re.sub(r"^/([A-Za-z]:/)", r"\1", value.replace("\\", "/"))
    value = posixpath.normpath(re.sub(r"[\x00-\x1f\x7f]", " ", value))
    home = str(Path.home())
    if value == home or value.startswith(home + "/"):
        value = "~" + value[len(home):]
    # The deployed relay measures its 64-character field in UTF-16 units.
    encoded = value.encode("utf-16-le", errors="replace")
    if len(encoded) <= 128:
        return value
    fingerprint = hashlib.sha256(encoded).hexdigest()[:8]
    return "…" + fingerprint + "…/" + encoded[-106:].decode("utf-16-le", errors="ignore").lstrip("/")


def transcript_directory(file, engine):
    if not file:
        return ""
    try:
        with open(file, "rb") as stream:
            for line in stream.read(128 * 1024).splitlines():
                try: row = json.loads(line)
                except (ValueError, UnicodeError): continue
                if not isinstance(row, dict): continue
                if engine == "codex":
                    if row.get("type") != "session_meta": continue
                    row = row.get("payload")
                if isinstance(row, dict) and row.get("cwd"):
                    return project_name(row["cwd"])
    except OSError:
        pass
    return ""


def timestamp(value):
    if isinstance(value, (int, float)):
        return int(value if value >= 10**12 else value * 1000)
    try:
        stamp = re.sub(r"(\.\d{6})\d+", r"\1", value).replace("Z", "+00:00")
        return int(datetime.fromisoformat(stamp).timestamp() * 1000)
    except (TypeError, ValueError, OverflowError):
        return 0


def tool_kind(name):
    name = str(name).split(".")[-1].lower()
    if name in ("exec_command", "bash", "run_command", "commandexecution"): return "command"
    if name in ("apply_patch", "edit", "multiedit", "write", "notebookedit"): return "edit"
    if name in ("read", "read_file", "view_image"): return "read"
    if name in ("glob", "grep", "web_search", "websearch", "webfetch"): return "search"
    if name in ("update_plan", "todowrite", "taskcreate", "taskupdate"): return "plan"
    return "tool"


def plan_progress(steps):
    if not isinstance(steps, list) or not steps or not all(isinstance(s, dict) for s in steps):
        return {}
    return {"done": sum(s.get("status") == "completed" for s in steps), "total": len(steps)}


def codex_progress(record):
    payload = record.get("payload")
    if not isinstance(payload, dict):
        return []
    kind = payload.get("type")
    if record.get("type") == "event_msg":
        events = {"user_message": "running", "task_started": "running", "turn_started": "running",
                  "task_complete": "idle", "turn_complete": "idle", "turn_completed": "idle", "turn_failed": "failed",
                  "turn_aborted": "interrupted", "web_search_end": "search",
                  "exec_command_end": "command", "patch_apply_end": "edit"}
        if kind in events:
            return [(events[kind], {})]
        item = payload.get("item")
        if kind != "item_completed" or not isinstance(item, dict):
            return []
        item_kind = item.get("type")
        if item_kind == "CommandExecution":
            if isinstance(item.get("exit_code"), int) and item["exit_code"] != 0:
                return [("tool_failed", {})]
            parsed = {str(cmd.get("type")).lower() for cmd in item.get("parsed_cmd") or [] if isinstance(cmd, dict)}
            return [("search" if parsed & {"search", "listfiles", "list_files"}
                     else "read" if "read" in parsed else "command", {})]
        if item_kind == "FileChange":
            return [("tool_failed" if str(item.get("status")).lower() == "failed" else "edit", {})]
        if item_kind == "WebSearch" or (item_kind == "Extension" and "search" in str(item.get("kind")).lower()):
            return [("search", {})]
        if item_kind == "Plan":
            return [("plan", {})]
    elif record.get("type") == "response_item":
        if kind == "message" and payload.get("role") == "assistant":
            return [("reply", {}), ("idle", {})] if payload.get("phase") == "final_answer" else [("update", {})]
        if kind in ("web_search_call", "image_search_call"): return [("search", {})]
        if kind in ("function_call", "custom_tool_call"):
            name = str(payload.get("name")).split(".")[-1]
            # The exec/wait wrappers carry no activity of their own. The client logs their child tools.
            if name in ("exec", "wait"): return []
            if name == "update_plan":
                try:
                    args = json.loads(payload.get("arguments", ""))
                except (ValueError, TypeError):
                    args = {}
                return [("plan", plan_progress(args.get("plan")) if isinstance(args, dict) else {})]
            return [(tool_kind(name), {})]
    return []


def claude_progress(record):
    kind = record.get("type")
    if kind == "result":
        if record.get("is_error") is True: return [("failed", {})]
        if record.get("subtype") == "success": return [("idle", {})]
    if kind == "system":
        return [("idle", {})] if record.get("subtype") == "turn_duration" else []
    if kind not in ("user", "assistant"): return []
    if kind == "assistant" and record.get("isApiErrorMessage") is True: return [("failed", {})]
    msg = record.get("message")
    if not isinstance(msg, dict): return []
    blocks = msg.get("content")
    blocks = [b for b in blocks if isinstance(b, dict)] if isinstance(blocks, list) else []
    if kind == "user":
        results = [b for b in blocks if b.get("type") == "tool_result"]
        if results:
            return [("tool_failed", {})] if any(b.get("is_error") for b in results) else []
        return [("running", {})] if not record.get("isMeta") else []
    actions = []
    for block in blocks:
        if block.get("type") == "tool_use":
            name = block.get("name")
            args = block.get("input") or {}
            detail = plan_progress(args.get("todos")) if name == "TodoWrite" and isinstance(args, dict) else {}
            actions.append((tool_kind(name), detail))
    if msg.get("stop_reason") in ("end_turn", "stop_sequence"):
        actions.append(("idle", {}))
    elif not actions and any(b.get("type") == "text" for b in blocks):
        actions.append(("update", {}))
    return actions


def tail_records(file):
    if not file:
        return
    try:
        with open(file, "rb") as stream:
            stream.seek(max(0, os.fstat(stream.fileno()).st_size - TAIL_SIZE))
            lines = stream.read(TAIL_SIZE).splitlines()
    except OSError:
        return
    for line in lines:
        try:
            record = json.loads(line)
        except (ValueError, UnicodeError):
            continue
        if isinstance(record, dict):
            yield record


def visible_commentary(record, engine):
    if engine == "antigravity":
        if (record.get("type"), record.get("source"), record.get("status")) == ("PLANNER_RESPONSE", "MODEL", "DONE"):
            return record.get("content")
        return None
    if engine == "claude":
        msg = record.get("message")
        if (record.get("type") != "assistant" or not isinstance(msg, dict) or
                record.get("isMeta") or record.get("isSidechain") or record.get("isApiErrorMessage") or
                msg.get("role", "assistant") != "assistant" or msg.get("stop_reason") in ("end_turn", "stop_sequence")):
            return None
        blocks, text_type = msg.get("content"), "text"
    else:
        payload = record.get("payload")
        if not isinstance(payload, dict):
            return None
        if record.get("type") == "event_msg" and payload.get("type") == "item_completed":
            item = payload.get("item")
            if not isinstance(item, dict) or item.get("type") != "AgentMessage" or item.get("phase") != "commentary":
                return None
            blocks, text_type = item.get("content"), "Text"
        elif payload.get("phase") != "commentary":
            return None
        elif record.get("type") == "response_item" and payload.get("type") == "message" and payload.get("role") == "assistant":
            if payload.get("recipient") not in (None, "all") or payload.get("channel") not in (None, "commentary"):
                return None
            blocks, text_type = payload.get("content"), "output_text"
        elif record.get("type") == "event_msg" and payload.get("type") == "agent_message":
            return payload.get("message")
        else:
            return None
    if isinstance(blocks, list):
        return " ".join(b["text"] for b in blocks if isinstance(b, dict) and b.get("type") == text_type and isinstance(b.get("text"), str))
    return None


def remember_commentary(entries, when, value):
    if not when or not isinstance(value, str):
        return
    line = " ".join(value.split())
    if not line:
        return
    # The relay validates JavaScript string length. Keep a complete code point at the cut.
    encoded = line.encode("utf-16-le", errors="replace")
    if len(encoded) > COMMENTARY_UNITS * 2:
        line = encoded[:(COMMENTARY_UNITS - 1) * 2].decode("utf-16-le", errors="ignore").rstrip() + "…"
    else:
        line = encoded.decode("utf-16-le")
    if any(old["text"] == line and abs(when - old["at"]) <= 2000 for old in entries):
        return
    entries.append({"at": when, "text": line})
    entries.sort(key=lambda r: r["at"])
    del entries[:-COMMENTARY_LIMIT]


def last_turn(file, engine, commentary=None):
    state, at, title, history = "open", 0, "", []
    for record in tail_records(file):
        when = timestamp(record.get("timestamp"))
        if commentary is not None:
            remember_commentary(commentary, when, visible_commentary(record, engine))
        if engine == "claude" and record.get("type") == "custom-title":
            title = text(record.get("customTitle"), 48)
        if engine == "claude" and record.get("subtype") == "turn_duration" and state in ("idle", "failed", "interrupted"):
            continue
        if not when or when < at: continue
        actions = codex_progress(record) if engine == "codex" else claude_progress(record)
        for kind, detail in actions:
            at = when
            state = kind if kind in ("idle", "interrupted", "failed") else "running"
            entry = {"kind": kind, "at": at, **detail}
            if history and history[-1]["kind"] == kind:
                if kind == "plan" and "total" not in detail and "total" in history[-1]:
                    continue
                history[-1] = entry
            else:
                history.append(entry)
                history = history[-HISTORY_SIZE:]
    return state, at, title, history


def collect_handles(proc_root):
    sessions = {engine: {} for engine in ("codex", "claude", "antigravity")}
    registered = {p.stem for p in (CLAUDE / "sessions").glob("*.json")}
    for proc in proc_root.iterdir():
        if not proc.name.isdigit():
            continue
        try:
            if proc.stat().st_uid != os.getuid():
                continue
            name = (proc / "comm").read_text().strip().lower()
            if name in ("codex", "claude", "claude-code"):
                engine = "codex" if name == "codex" else "claude"
            elif name == "antigravity" or name.startswith("language_server"):
                if "antigravity" not in os.readlink(proc / "exe").lower(): continue
                engine = "antigravity"
            elif proc.name in registered and "/claude/" in os.readlink(proc / "exe").lower():
                engine = "claude"
            elif name in ("node", "bun"):
                args = (proc / "cmdline").read_bytes().split(b"\0")[:2]
                if not any(b"@anthropic-ai/claude-code/" in arg for arg in args): continue
                engine = "claude"
            else:
                continue
            seen = sessions[engine]
            for fd in (proc / "fd").iterdir():
                try: p = Path(os.readlink(fd))
                except OSError: continue
                if engine == "codex" and p.parent == CODEX / "thread-writer-locks" and re.fullmatch(UUID + r"\.lock", p.name):
                    seen.setdefault(p.stem, {})
                elif engine == "codex" and CODEX / "sessions" in p.parents:
                    match = re.fullmatch(r"rollout-.*-(" + UUID + r")\.jsonl", p.name)
                    if match: seen.setdefault(match[1], {})["log"] = p
                elif engine == "antigravity" and p.parent in (ANTIGRAVITY / "presence", ANTIGRAVITY / "conversations"):
                    match = re.fullmatch("(" + UUID + r")\.(?:lock|db(?:-wal|-shm)?)", p.name)
                    if match: seen.setdefault(match[1], {})
                elif engine == "claude" and CLAUDE / "projects" in p.parents and re.fullmatch(UUID + r"\.jsonl", p.name):
                    seen.setdefault(p.stem, {}).update(log=p, cwd=os.readlink(proc / "cwd"))
            if engine == "claude":
                info = {}
                try:
                    info = json.loads((CLAUDE / "sessions" / (proc.name + ".json")).read_text())
                except (OSError, ValueError): pass
                if not isinstance(info, dict): info = {}
                native = info.get("sessionId") or info.get("session_id")
                if not native:
                    args = (proc / "cmdline").read_bytes().decode(errors="replace").split("\0")
                    for i, arg in enumerate(args[:-1]):
                        if arg in ("--resume", "-r", "--session-id"): native = args[i+1]
                if isinstance(native, str) and re.fullmatch(UUID, native):
                    seen.setdefault(native, {}).update(cwd=info.get("cwd") or os.readlink(proc / "cwd"),
                                                       title=info.get("name") or info.get("customTitle"))
        except (OSError, ValueError):
            continue
    return sessions


def query_open(db_path, table, key, columns, ids):
    if not ids or not db_path.is_file():
        return {}
    with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
        available = {r[1] for r in db.execute("PRAGMA table_info(" + table + ")")}
        if key not in available:
            return {}
        selected = [c for c in columns if c in available]
        fields = [key] + selected
        rows = {}
        for start in range(0, len(ids), 200):
            batch = ids[start:start + 200]
            sql = "SELECT " + ",".join(fields) + " FROM " + table + " WHERE " + key + " IN (" + ",".join("?" for _ in batch) + ")"
            rows.update((r[0], dict(zip(fields, r))) for r in db.execute(sql, batch))
        return rows


def gravity_progress(native, row, state, at):
    count = row.get("step_count")
    db_path = ANTIGRAVITY / "conversations" / (native + ".db")
    if not isinstance(count, int) or state in ("open", "running"):
        try:
            with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True, timeout=0.25)) as db:
                latest = db.execute("SELECT idx FROM steps ORDER BY idx DESC LIMIT 1").fetchone()
            if latest and isinstance(latest[0], int) and latest[0] + 1 > (count or 0):
                count = latest[0] + 1
                changed = max(p.stat().st_mtime_ns for p in (db_path, Path(str(db_path) + "-wal")) if p.is_file())
                at = max(at, changed // 1000000)
        except (OSError, ValueError, sqlite3.Error):
            pass
    history = []
    if isinstance(count, int) and count > 0 and at:
        history.append({"kind": "steps", "count": count, "at": at})
    if state in ("running", "interrupted", "failed") and at:
        history.append({"kind": state, "at": at})
    return at, history


def gravity_workspace(row):
    try: workspaces = json.loads(row.get("workspace_uris") or "[]")
    except (ValueError, TypeError): return ""
    if isinstance(workspaces, list):
        return next((name for value in workspaces if (name := project_name(value))), "")
    return ""


def gravity_parent_workspace(native, summaries):
    # A subtrajectory can have its own live DB and no summary. Its parent-reference
    # metadata carries a length-delimited parent conversation ID (protobuf field 6).
    db_path = ANTIGRAVITY / "conversations" / (native + ".db")
    try:
        with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True, timeout=0.25)) as db:
            row = db.execute("SELECT data FROM parent_references ORDER BY idx DESC LIMIT 1").fetchone()
        if row and isinstance(row[0], bytes):
            match = re.search(rb"\x32\x24(" + UUID.encode() + rb")$", row[0])
            if match:
                parent = match[1].decode()
                if parent != native:
                    info = summaries.get(parent)
                    if info is None:
                        info = query_open(ANTIGRAVITY / "conversation_summaries.db", "conversation_summaries",
                                          "conversation_id", ["workspace_uris"], [parent]).get(parent, {})
                    return gravity_workspace(info)
    except (OSError, sqlite3.Error):
        pass
    return ""


def collect(proc_root=Path("/proc"), include_commentary=False):
    found = collect_handles(proc_root)
    codex = query_open(CODEX / "state_5.sqlite", "threads", "id",
                       ["name", "cwd", "rollout_path", "archived", "updated_at_ms", "updated_at"], list(found["codex"]))
    gravity = query_open(ANTIGRAVITY / "conversation_summaries.db", "conversation_summaries", "conversation_id",
                         ["title", "workspace_uris", "last_modified_time", "last_user_input_time", "step_count", "status", "not_fully_idle", "killed"],
                         list(found["antigravity"]))
    result = []
    for engine, handles in found.items():
        for native, handle in handles.items():
            state, at, title, project = "open", 0, "", ""
            commentary = [] if include_commentary else None
            if engine == "codex":
                row = codex.get(native, {})
                if row.get("archived") or (not row and "log" not in handle):
                    continue
                log = handle.get("log") or row.get("rollout_path")
                state, at, _, history = last_turn(log, engine, commentary)
                at = at or timestamp(row.get("updated_at_ms") or row.get("updated_at"))
                title = text(row.get("name"), 48)
                project = project_name(row.get("cwd")) or transcript_directory(log, engine)
            elif engine == "antigravity":
                row = gravity.get(native, {})
                status = str(row.get("status") or "").upper()
                if row.get("killed"): state = "interrupted"
                elif status == "FAILED" or status.endswith("_FAILED"): state = "failed"
                elif row.get("not_fully_idle") or status == "RUNNING" or status.endswith("_RUNNING"): state = "running"
                elif status == "IDLE" or status.endswith("_IDLE"): state = "idle"
                project = gravity_workspace(row) or gravity_parent_workspace(native, gravity)
                title, at = text(row.get("title"), 48), timestamp(row.get("last_modified_time"))
                at, history = gravity_progress(native, row, state, at)
                if include_commentary:
                    log = ANTIGRAVITY / "brain" / native / ".system_generated/logs/transcript.jsonl"
                    for record in tail_records(log):
                        remember_commentary(commentary, timestamp(record.get("created_at")), visible_commentary(record, engine))
            else:
                log = handle.get("log") or next((CLAUDE / "projects").glob("*/" + native + ".jsonl"), None)
                state, at, title, history = last_turn(log, engine, commentary)
                title = text(handle.get("title") or title, 48)
                project = transcript_directory(log, engine) or project_name(handle.get("cwd"))
            result.append({"engine": engine, "sessionId": hashlib.sha256(native.encode()).hexdigest()[:32],
                           "project": project, "title": title, "state": state, "updatedAt": at, "progress": history})
            if include_commentary:
                result[-1]["commentary"] = commentary
            if engine == "antigravity" and row.get("last_user_input_time"):
                result[-1]["turnStartedAt"] = timestamp(row["last_user_input_time"])
    return sorted(result, key=lambda s: (s["engine"], s["sessionId"]))


if __name__ == "__main__":
    print(json.dumps(collect(include_commentary=os.environ.get("MONITOR_COMMENTARY", "").lower() in ("1", "true")), ensure_ascii=False))
