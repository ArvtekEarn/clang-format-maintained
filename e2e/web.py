"""End-to-end in a real VS Code (web server build + Chromium via Playwright) with a real clang-format binary.
The web build runs the extension host on the server (as Remote-SSH / WSL / Codespaces) and the UI in the browser.

Usage: python3 e2e/web.py --vsix clang-format-maintained.vsix --clang-format /path/to/clang-format
         [--server /tmp/vsserver/vscode-server-linux-x64-web] [--port 8152] [--original] [--shot out.png]
--original runs the same checks against the original xaver.clang-format .vsix and reports what fails, exit 0.
Without it, any FAIL exits 1. Each check saves the file and compares it with what clang-format prints itself.

 1 Format Document on a .cpp with a .clang-format (IndentWidth 4): same text as clang-format's own output
 2 UTF-8 text (accents, CJK, emoji) before the edits: offsets right, text intact
 3 Format Selection changes only the selected line
 4 a .mts file keeps `?.` and `??` (upstream #150: formatted as C++)
 5 a file listed in .clang-format-ignore is left alone, the same text outside it is formatted (upstream #167)
 6 an unsaved (untitled) C++ buffer is formatted (upstream #110)
 7 a broken .clang-format shows a "Clang-Format:" notification instead of failing silently
 8 executable "${env.UNSET_VAR}<abs path>" still finds clang-format (upstream PR #188: "undefined/...")"""
import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--vsix", required=True)
ap.add_argument("--clang-format", required=True)
ap.add_argument("--server", default="/tmp/vsserver/vscode-server-linux-x64-web")
ap.add_argument("--port", type=int, default=8152)
ap.add_argument("--original", action="store_true")
ap.add_argument("--shot", default="")
a = ap.parse_args()
CF = os.path.abspath(a.clang_format)

with socket.socket() as s:
    if s.connect_ex(("127.0.0.1", a.port)) == 0:
        sys.exit(f"port {a.port} is already in use: pick another with --port")

root = tempfile.mkdtemp(prefix="cfm-e2e-")
ws = os.path.join(root, "proj")
for d in [".vscode", "src", "gen", "bad"]:
    os.makedirs(os.path.join(ws, d))
W = lambda name, text: open(os.path.join(ws, name), "w", encoding="utf-8").write(text)
R = lambda name: open(os.path.join(ws, name), encoding="utf-8").read()
W(".clang-format", "BasedOnStyle: LLVM\nIndentWidth: 4\n")
W(".clang-format-ignore", "gen/*\n")
W("bad/.clang-format", "BasedOnStyle: LLVM\nNoSuchOption: [unclosed\n")
SRC = {
    "src/a.cpp": "int main(){\nint x=1;\nif(x){return  x;}\nreturn 0;}\n",
    "src/u.cpp": "// é ü 中文 😀😀\nconst char*s=\"😀\";int   f(){\nreturn 1;}\n",
    "src/r.cpp": "int   a  =  1;\nint   b  =  2;\nint   c  =  3;\n",
    "src/m.mts": "const v = obj?.a ?? 1;\nexport function f(a:number){return a?.toString()??'';}\n",
    "gen/g.cpp": "int   generated  =  1;\n",
    "src/g2.cpp": "int   generated  =  1;\n",
    "bad/b.cpp": "int   y  =  2;\n",
}
for k, v in SRC.items():
    W(k, v)


def direct(rel, style_file_dir=None):
    return subprocess.run([CF, f"-assume-filename={os.path.join(ws, rel)}"], input=SRC[rel], capture_output=True,
                          text=True, cwd=os.path.dirname(os.path.join(ws, rel))).stdout


settings = {"workbench.startupEditor": "none", "files.autoSave": "off", "editor.formatOnSave": False,
            "clang-format.executable": CF,
            "workbench.editor.untitled.hint": "hidden"}
json.dump(settings, open(os.path.join(ws, ".vscode", "settings.json"), "w"))

code = os.path.join(a.server, "bin", "code-server")
common = ["--extensions-dir", os.path.join(root, "ext"), "--server-data-dir", os.path.join(root, "data")]
vsix = os.path.abspath(a.vsix)
subprocess.run([code, *common, "--install-extension", vsix], check=True, capture_output=True)
srv = subprocess.Popen([code, *common, "--host", "127.0.0.1", "--port", str(a.port), "--without-connection-token",
                        "--accept-server-license-terms"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
results = []


def check(name, ok, detail=""):
    results.append(("PASS " if ok else "FAIL ") + name + ("" if ok else f": {str(detail)[:300]!r}"))


try:
    for _ in range(60):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", a.port)) == 0:
                break
        time.sleep(0.5)
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        pg = b.new_page(viewport={"width": 1500, "height": 950})
        pg.goto(f"http://127.0.0.1:{a.port}/?folder={ws}")
        pg.wait_for_selector(".monaco-workbench", timeout=90000)
        time.sleep(6)
        for _ in range(20):  # trust the folder, as a user who cloned it would
            yes = pg.get_by_role("button", name="Yes, I trust the authors")
            if yes.count():
                yes.first.click(); time.sleep(3)
            if pg.locator(".statusbar-item", has_text="Restricted Mode").count():
                break
            time.sleep(1)
        for _ in range(3):
            if not pg.locator(".statusbar-item", has_text="Restricted Mode").count():
                break
            pg.locator(".statusbar-item", has_text="Restricted Mode").first.click(); time.sleep(3)
            btn = pg.locator(".workspace-trust-editor .monaco-button", has_text="Trust").first
            if btn.count():
                btn.click(); time.sleep(4)
        check("0 workspace trusted", not pg.locator(".statusbar-item", has_text="Restricted Mode").count())
        while pg.locator(".monaco-modal-editor-block").count():
            pg.keyboard.press("Escape"); time.sleep(1)
        pg.keyboard.press("Control+k"); pg.keyboard.press("w"); time.sleep(2)
        while pg.locator(".monaco-modal-editor-block").count():
            pg.keyboard.press("Escape"); time.sleep(1)

        def click_editor():
            try:
                pg.click(".editor-group-container.active .monaco-editor .view-lines", timeout=5000)
            except Exception:  # an overlay (e.g. an empty-editor watermark) is in the way: focus by keyboard
                pg.keyboard.press("Control+1")
            time.sleep(0.3)

        def palette(cmd):
            pg.keyboard.press("F1"); time.sleep(0.8)
            pg.keyboard.type(cmd); time.sleep(1.2); pg.keyboard.press("Enter"); time.sleep(0.8)

        def open_file(rel):
            pg.keyboard.press("Control+p"); time.sleep(1)
            pg.keyboard.type(rel); time.sleep(1.5); pg.keyboard.press("Enter"); time.sleep(2)
            click_editor()

        def format_and_save(rel, select_line=None):
            open_file(rel)
            if select_line:
                pg.keyboard.press("Control+g"); time.sleep(0.4); pg.keyboard.type(str(select_line)); pg.keyboard.press("Enter")
                time.sleep(0.4); pg.keyboard.press("Home"); pg.keyboard.press("Shift+End"); time.sleep(0.3)
                palette("Format Selection")
            else:
                palette("Format Document")
            time.sleep(3)
            pg.keyboard.press("Escape")
            pg.keyboard.press("Control+s"); time.sleep(1.5)
            return R(rel)

        def notifications():  # Escape hides toasts: read the notification center instead
            palette("Notifications: Show Notifications"); time.sleep(1.5)
            t = " | ".join(pg.locator(".notifications-center .monaco-list-row, .notification-toast").all_inner_texts())
            pg.keyboard.press("Escape")
            return t

        # 1 + 2 + 3
        got = format_and_save("src/a.cpp")
        check("1 Format Document == clang-format's own output (IndentWidth 4)", got == direct("src/a.cpp") and got != SRC["src/a.cpp"], got)
        got = format_and_save("src/u.cpp")
        check("2 UTF-8 (é 中文 😀) before the edits: same as clang-format", got == direct("src/u.cpp") and "😀😀" in got, got)
        got = format_and_save("src/r.cpp", select_line=2)
        check("3 Format Selection changes line 2 only", got == "int   a  =  1;\nint b = 2;\nint   c  =  3;\n", got)
        # 4
        got = format_and_save("src/m.mts")
        check("4 .mts keeps ?. and ?? (#150)", "obj?.a ?? 1" in got and "a?.toString() ?? ''" in got and got != SRC["src/m.mts"], got)
        # 5
        got = format_and_save("gen/g.cpp")
        got2 = format_and_save("src/g2.cpp")  # control: the same text outside gen/ is formatted at this point
        check("5 file in .clang-format-ignore left alone, same text elsewhere formatted (#167)",
              got == SRC["gen/g.cpp"] and got2 == "int generated = 1;\n", (got, got2))
        # 7
        format_and_save("bad/b.cpp")
        n = notifications()
        check("7 broken .clang-format → 'Clang-Format:' notification", "Clang-Format" in n, n)
        for _ in range(3):
            palette("Notifications: Clear All Notifications")
        # 6 untitled
        pg.keyboard.press("Control+n"); time.sleep(1.5)
        palette("Change Language Mode"); time.sleep(0.5)
        pg.keyboard.type("C++"); time.sleep(1.2); pg.keyboard.press("Enter"); time.sleep(2)
        click_editor()
        pg.keyboard.type("int   z  =  3;"); time.sleep(0.5)
        palette("Format Document"); time.sleep(3)
        txt = pg.locator(".editor-group-container.active .view-lines").inner_text().replace(" ", " ").strip()
        if pg.locator(".quick-input-widget:visible").count():
            pg.keyboard.press("Escape")
        check("6 untitled C++ buffer formatted (#110)", txt == "int z = 3;", txt)
        if a.shot:
            pg.screenshot(path=a.shot)
        pg.keyboard.press("Control+a"); pg.keyboard.press("Delete")
        palette("View: Revert and Close Editor"); time.sleep(1)
        # 8 unset env var prefix in the executable path
        settings["clang-format.executable"] = "${env.CFM_E2E_UNSET}" + CF
        json.dump(settings, open(os.path.join(ws, ".vscode", "settings.json"), "w"))
        time.sleep(3)
        W("src/a.cpp", SRC["src/a.cpp"]); time.sleep(2)
        got = format_and_save("src/a.cpp")
        check("8 executable '${env.UNSET}/abs/path' still works (PR #188)", got == direct("src/a.cpp"), got)
        b.close()
finally:
    srv.terminate()
    try:
        srv.wait(10)
    except subprocess.TimeoutExpired:
        srv.kill()
    for pid in os.listdir("/proc"):
        try:
            cmd = open(f"/proc/{pid}/cmdline", "rb").read() if pid.isdigit() else b""
            if root.encode() in cmd:
                os.kill(int(pid), 15)
        except (OSError, ProcessLookupError):
            pass

print(f"vsix {os.path.basename(a.vsix)}{' (original)' if a.original else ''}")
print("\n".join(results))
shutil.rmtree(root, ignore_errors=True)
failed = any(r.startswith("FAIL") for r in results)
sys.exit(1 if failed and not a.original else 0)
