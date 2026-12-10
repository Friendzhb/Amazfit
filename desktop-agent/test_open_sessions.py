import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import open_sessions as monitor


class ProgressTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.log = self.root / "turn.jsonl"

    def transcript(self, rows):
        self.log.write_text("".join(json.dumps(dict(row, timestamp=1700000000 + i)) + "\n"
                                    for i, row in enumerate(rows)))

    def test_codex_open_mid_turn_and_terminal_event(self):
        def completed(item):
            return {"type": "event_msg", "payload": {"type": "item_completed", "item": item}}
        records = [
            completed({"type": "Reasoning", "raw_content": ["private"]}),
            completed({"type": "CommandExecution", "command": "private", "aggregated_output": "private",
                       "exit_code": 0, "parsed_cmd": [{"type": "Read", "path": "/private/file"}]}),
            completed({"type": "FileChange", "changes": {"/private/file": {}}}),
            {"type": "response_item", "payload": {"type": "function_call", "name": "update_plan",
             "arguments": json.dumps({"plan": [{"step": "private", "status": "completed"},
                                               {"step": "private", "status": "in_progress"}]})}},
            completed({"type": "Plan", "text": "private"}),
            {"type": "event_msg", "payload": {"type": "token_count"}},
        ]
        self.transcript(records)
        state, _, _, history = monitor.last_turn(self.log, "codex")
        self.assertEqual(state, "running")
        self.assertEqual([r["kind"] for r in history], ["read", "edit", "plan"])
        self.assertEqual((history[-1]["done"], history[-1]["total"]), (1, 2))
        self.assertNotIn("private", json.dumps(history))
        self.transcript(records + [{"type": "event_msg", "payload": {"type": "task_complete"}}])
        self.assertEqual(monitor.last_turn(self.log, "codex")[0], "idle")

    def test_claude_existing_tools_before_hooks(self):
        self.transcript([
            {"type": "custom-title", "customTitle": "Release"},
            {"type": "user", "message": {"content": "private"}},
            {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Edit",
                "input": {"file_path": "/private"}}], "stop_reason": "tool_use"}},
            {"type": "user", "message": {"content": [{"type": "tool_result", "is_error": True, "content": "private"}]}},
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "private"}], "stop_reason": "end_turn"}},
        ])
        state, _, title, history = monitor.last_turn(self.log, "claude")
        self.assertEqual((state, title), ("idle", "Release"))
        self.assertEqual([r["kind"] for r in history], ["running", "edit", "tool_failed", "idle"])
        self.assertNotIn("private", json.dumps(history))

    def test_antigravity_has_steps_before_summary_registration(self):
        conversations = self.root / "conversations"
        conversations.mkdir()
        with sqlite3.connect(conversations / "session.db") as db:
            db.execute("CREATE TABLE steps(idx INTEGER PRIMARY KEY, step_payload TEXT)")
            db.execute("INSERT INTO steps VALUES(19, 'private')")
        with patch.object(monitor, "ANTIGRAVITY", self.root):
            at, history = monitor.gravity_progress("session", {}, "open", 0)
        self.assertGreater(at, 0)
        self.assertEqual(history, [{"at": at, "kind": "steps", "count": 20}])

    def test_codex_reads_only_displayed_commentary_once_even_after_tool_activity(self):
        msg = {"type": "message", "role": "assistant", "phase": "commentary",
               "content": [{"type": "output_text", "text": "正在核对页面。"}, {"type": "reasoning_text", "text": "private"}]}
        duplicate = {"type": "AgentMessage", "phase": "commentary", "content": [{"type": "Text", "text": "正在核对页面。"}]}
        self.transcript([
            {"type": "response_item", "payload": msg},
            {"type": "event_msg", "payload": {"type": "item_completed", "item": duplicate}},
            {"type": "event_msg", "payload": {"type": "agent_message", "phase": "commentary", "message": "正在核对页面。"}},
            {"type": "response_item", "payload": dict(msg, phase="final_answer")},
            {"type": "response_item", "payload": dict(msg, role="user")},
            {"type": "response_item", "payload": dict(msg, channel="analysis")},
            {"type": "response_item", "payload": {"type": "reasoning", "summary": "private"}},
            *[{"type": "event_msg", "payload": {"type": "exec_command_end", "output": "private"}}] * 8,
        ])
        updates = []
        monitor.last_turn(self.log, "codex", updates)
        self.assertEqual(updates, [{"at": 1700000000000, "text": "正在核对页面。"}])

    def test_claude_visible_text_and_tool_use_in_same_message(self):
        blocks = [{"type": "thinking", "thinking": "private"}, {"type": "text", "text": "我正在检查换行。"},
                  {"type": "tool_use", "name": "Read", "input": {"file_path": "private"}}]
        row = {"type": "assistant", "message": {"role": "assistant", "content": blocks, "stop_reason": "tool_use"}}
        self.transcript([row, dict(row, isSidechain=True), dict(row, isMeta=True), dict(row, isApiErrorMessage=True),
                         {"type": "assistant", "message": {"content": blocks, "stop_reason": "end_turn"}}])
        updates = []
        monitor.last_turn(self.log, "claude", updates)
        self.assertEqual(updates, [{"at": 1700000000000, "text": "我正在检查换行。"}])

    def test_antigravity_public_planner_text_and_utf16_budget(self):
        logs = self.root / "brain/session/.system_generated/logs"
        logs.mkdir(parents=True)
        row = {"type": "PLANNER_RESPONSE", "source": "MODEL", "status": "DONE", "thinking": "private",
               "content": "已完成分页检查。", "created_at": 1700000000}
        values = [dict(row, created_at=1700000000+i, content="步骤" + str(i)) for i in range(3)] + [
            dict(row, content="测" + "🪐" * 200, created_at=1700000003),
            dict(row, source="USER_EXPLICIT", content="private"), dict(row, type="GENERIC", content="private")]
        (logs / "transcript.jsonl").write_text("\n".join(json.dumps(value) for value in values))
        handles = {"codex": {}, "claude": {}, "antigravity": {"session": {}}}
        with patch.object(monitor, "ANTIGRAVITY", self.root), patch.object(monitor, "collect_handles", return_value=handles):
            self.assertNotIn("commentary", monitor.collect()[0])
            updates = monitor.collect(include_commentary=True)[0]["commentary"]
        self.assertEqual([r["text"] for r in updates[:2]], ["步骤1", "步骤2"])
        self.assertTrue(updates[-1]["text"].endswith("…"))
        self.assertLessEqual(len(updates[-1]["text"].encode("utf-16-le")), 640)
        self.assertNotIn("private", json.dumps(updates))

    def test_project_paths_survive_aliases_same_named_dirs_and_wire_limit(self):
        home = Path.home()
        expected = "~/分组 A/repo"
        self.assertEqual(monitor.project_name((home / "分组 A/repo").as_uri()), expected)
        self.assertEqual(monitor.project_name(str(home / "分组 A/repo/")), expected)
        self.assertEqual(monitor.gravity_workspace({"workspace_uris": json.dumps([{}, {"uri": (home / "分组 A/repo").as_uri()}])}), expected)
        self.assertEqual(monitor.project_name("file:///C:/Work/My%20App"), "C:/Work/My App")
        self.assertNotEqual(monitor.project_name(str(home / "分组 B/repo")), expected)
        self.assertEqual(monitor.project_name(str(home)), "~")
        tail = "/🪐" * 50 + "/repo"
        compact = monitor.project_name("/one" + tail)
        self.assertLessEqual(len(compact.encode("utf-16-le")), 128)
        self.assertTrue(compact.endswith("/repo"))
        self.assertNotEqual(compact, monitor.project_name("/two" + tail))

    def test_client_directory_and_explicit_final_response_without_separate_end_event(self):
        project = str(Path.home() / "watch")
        self.transcript([
            {"type": "session_meta", "payload": {"cwd": project}},
            {"type": "response_item", "payload": {"type": "message", "role": "assistant", "phase": "final_answer", "content": "private"}},
        ])
        self.assertEqual(monitor.transcript_directory(self.log, "codex"), "~/watch")
        state, _, _, history = monitor.last_turn(self.log, "codex")
        self.assertEqual(state, "idle")
        self.assertEqual([s["kind"] for s in history], ["reply", "idle"])
        self.transcript([{"type": "user", "cwd": project}, {"type": "result", "subtype": "success"}])
        self.assertEqual(monitor.transcript_directory(self.log, "claude"), "~/watch")
        self.assertEqual(monitor.last_turn(self.log, "claude")[0], "idle")

    def test_antigravity_subtrajectory_uses_its_explicit_parent_directory(self):
        parent = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        conversations = self.root / "conversations"
        conversations.mkdir()
        with sqlite3.connect(conversations / "child.db") as db:
            db.execute("CREATE TABLE parent_references(idx INTEGER PRIMARY KEY, data BLOB)")
            db.execute("INSERT INTO parent_references VALUES(0, ?)", (b"\x32\x24" + parent.encode(),))
        with patch.object(monitor, "ANTIGRAVITY", self.root):
            self.assertEqual(monitor.gravity_parent_workspace("child", {parent: {"workspace_uris": '["file:///work/repo"]'}}), "/work/repo")
            self.assertFalse(monitor.gravity_parent_workspace("child", {}))


if __name__ == "__main__":
    unittest.main()
