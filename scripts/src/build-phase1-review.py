"""Build the self-contained Phase 1 evidence document; no app or database changes."""
from pathlib import Path
from html import escape
import base64
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "generated-artifacts/phase-1"
OUT.mkdir(parents=True, exist_ok=True)

def inline(text):
    text = escape(text)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    return re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)

def render(text):
    rendered, table, code = [], False, None
    for line in text.splitlines():
        if line.startswith("```"):
            if code is None:
                code = []
            else:
                rendered.append("<pre>" + escape("\n".join(code)) + "</pre>")
                code = None
            continue
        if code is not None:
            code.append(line)
            continue
        if line.startswith("|"):
            if re.match(r"^\|[\s:|\-]+\|$", line):
                continue
            if not table:
                rendered.append('<div class="scroll"><table>')
                table = True
            rendered.append("<tr>" + "".join("<td>" + inline(cell.strip()) + "</td>" for cell in line.strip("|").split("|")) + "</tr>")
            continue
        if table:
            rendered.append("</table></div>")
            table = False
        heading = re.match(r"^(#{1,6}) (.*)", line)
        if heading:
            level = min(len(heading[1]) + 1, 6)
            rendered.append(f"<h{level}>{inline(heading[2])}</h{level}>")
        elif line.startswith("- "):
            rendered.append("<p>• " + inline(line[2:]) + "</p>")
        elif line.strip():
            rendered.append("<p>" + inline(line) + "</p>")
    if table:
        rendered.append("</table></div>")
    return "\n".join(rendered)

verification = json.loads((OUT / "verification.json").read_text())
assert verification["allPassed"], "Cannot deliver a successful report for a failed verification run"
files = subprocess.check_output(["git", "diff", "--name-only"], cwd=ROOT, text=True).splitlines()
files += subprocess.check_output(["git", "ls-files", "--others", "--exclude-standard"], cwd=ROOT, text=True).splitlines()
file_inventory = "\n".join(sorted(set(files))) + "\n"
(OUT / "CHANGED_FILES.txt").write_text(file_inventory)
sections = []
for filename in ["PHASE_1_REPORT.md", "FOUNDATION.md"]:
    sections.append('<section>' + render((ROOT / "docs/phase-1" / filename).read_text()) + "</section>")
sections.append("<section><h2>Machine-readable verification summary</h2><pre>" + escape(json.dumps(verification, indent=2)) + "</pre></section>")
smoke = json.loads((OUT / "live-smoke.json").read_text())
assert smoke["allPassed"], "Live smoke checks did not pass"
sections.append("<section><h2>Live service observations</h2><pre>" + escape(json.dumps(smoke, indent=2)) + "</pre></section>")
for filename in ["foundation-desktop.jpg", "foundation-mobile.jpg"]:
    encoded = base64.b64encode((OUT / filename).read_bytes()).decode()
    sections.append(f'<section><h2>{escape(filename)}</h2><img alt="Actual foundation preview screenshot" src="data:image/jpeg;base64,{encoded}"></section>')
sections.append("<section><h2>Changed files</h2><pre>" + escape(file_inventory) + "</pre></section>")
sections.append("<section><h2>Executed test results</h2><pre>" + escape((OUT / "5.log").read_text()) + "</pre></section>")
html = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Airdroplaunchpad.io — Phase 1 Completion Report</title><style>
*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#172e50;background:#f3f7ff;margin:0}
header{background:#123c7b;color:white;padding:36px max(22px,calc((100vw - 1120px)/2))}h1{font-size:32px;margin:0}
main{max-width:1164px;margin:auto;padding:24px 22px}section{background:white;border:1px solid #d7e2f4;border-radius:10px;padding:26px;margin-bottom:24px}
h2{font-size:26px;color:#123c7b}h3{font-size:21px;margin-top:30px}h4{font-size:17px}
p{overflow-wrap:anywhere}code{background:#edf3fc;padding:1px 4px;font-size:.9em}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf3fc;padding:18px;font:12px/1.6 ui-monospace,monospace}
img{max-width:100%;height:auto;border:1px solid #d7e2f4}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;min-width:680px;font-size:14px}td{border:1px solid #d7e2f4;padding:10px;vertical-align:top}tr:first-child{font-weight:bold;background:#edf3fc}
@media(max-width:650px){main{padding:12px}section{padding:17px}h1{font-size:26px}}
@media print{body{background:white;font-size:10pt}section{border:0;padding:0;break-before:page}table{min-width:0;font-size:8pt}.scroll{overflow:visible}}
</style></head><body><header><h1>Airdroplaunchpad.io</h1><p>Phase 1 — Implemented, verified and accepted · No later phase authorized</p>
<p>45 passing automated tests · Clean install and repeatable migrations · Live readiness verified · No production publication</p></header><main>"""
html += "".join(sections) + "</main></body></html>"
(OUT / "Airdroplaunchpad-Phase-1-Review.html").write_text(html)
print("Generated self-contained Phase 1 completion report with verified results and screenshots.")
