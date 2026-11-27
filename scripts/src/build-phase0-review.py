"""Validate the Phase 0 documentation and build a self-contained review file.

Uses the Python standard library only. It does not run or alter the application.
Run from the repository root: python3 scripts/src/build-phase0-review.py
"""

from datetime import datetime, timezone
from hashlib import sha256
from html import escape
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/phase-0"
OUTPUT = ROOT / "generated-artifacts/phase-0"
FILES = [
    "PROJECT_OVERVIEW.md",
    "BUSINESS_REQUIREMENTS.md",
    "BUSINESS_RULES.md",
    "REQUIREMENT_TRACEABILITY_MATRIX.md",
    "SYSTEM_ARCHITECTURE.md",
    "DATABASE_DESIGN.md",
    "API_DESIGN.md",
    "PHASE_ROADMAP.md",
    "PENDING_DECISIONS.md",
    "PHASE_0_REPORT.md",
]
checks = []


def check(condition, message):
    if not condition:
        raise ValueError(message)
    checks.append("PASS — " + message)


texts = {}
for filename in FILES:
    path = DOCS / filename
    check(path.is_file() and path.stat().st_size > 0, f"Required document exists: {filename}")
    texts[filename] = path.read_text()

expected_requirements = {f"BR-{number:02}" for number in range(1, 41)}
for filename in ["BUSINESS_REQUIREMENTS.md", "REQUIREMENT_TRACEABILITY_MATRIX.md"]:
    ids = re.findall(r"^\| (BR-\d+) \|", texts[filename], flags=re.M)
    check(len(ids) == 40 and set(ids) == expected_requirements,
          f"{filename} contains exactly one row for each BR-01–BR-40")

decisions = re.findall(r"^\| (D-\d+) \|", texts["PENDING_DECISIONS.md"], flags=re.M)
check(len(decisions) == 22 and set(decisions) == {f"D-{n:02}" for n in range(1, 23)},
      "Decision register contains unique D-01–D-22")
phases = re.findall(r"^\| (\d+) —", texts["PHASE_ROADMAP.md"], flags=re.M)
check(phases == [str(n) for n in range(16)], "All phases 0–15 appear once and in order")
rules = re.findall(r"^\| (R-\d+) \|", texts["BUSINESS_RULES.md"], flags=re.M)
check(len(rules) == 22 and len(set(rules)) == 22, "Business rules R-01–R-22 are unique")

for filename, text in texts.items():
    for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", text):
        if "://" not in target and not target.startswith("#"):
            check((DOCS / target.split("#")[0]).exists(),
                  f"Local document link resolves: {filename} → {target}")
    for decision in re.findall(r"\bD-\d{2}\b", text):
        check(decision in decisions, f"Decision reference resolves: {filename} → {decision}")

source = ROOT / ".local/conversation-workspace/files/attached_assets/Pasted--AIRDROPLAUNCHPAD-IO-Complete-Project-Overview-Business_1795757730372.txt"
check(source.exists(), "Preserved uploaded source exists")
check(len(source.read_text().splitlines()) == 1523, "Source has the referenced 1,523 lines")

report = texts["PHASE_0_REPORT.md"]
for heading in [
    "Phase and objective", "Requirements covered", "Files created / modified",
    "Database changes", "API changes", "Frontend changes", "Business rules implemented",
    "Verification and evidence", "Known limitations and unresolved issues",
    "Security implications", "Dependencies", "Acceptance status",
]:
    check("## " + heading in report, f"Phase report includes: {heading}")

check("**Status: ACCEPTED" in report and "“Accept baseline only”" in report,
      "Report records the user's explicit baseline-only acceptance")
check("No product implementation begins" in (ROOT / "replit.md").read_text(),
      "Collaborator guide preserves implementation gate")

OUTPUT.mkdir(parents=True, exist_ok=True)
timestamp = datetime.now(timezone.utc).isoformat()
results = (
    "Phase 0 documentation validation\n"
    f"Executed (UTC): {timestamp}\n"
    f"Source SHA-256: {sha256(source.read_bytes()).hexdigest()}\n\n"
    + "\n".join(checks)
    + f"\n\nRESULT: {len(checks)} structural checks passed.\n"
    "Phase 0 documentation baseline: ACCEPTED by user, 2026-11-27, baseline only.\n"
    "All pending decisions remain OPEN; Phase 1 implementation is NOT AUTHORIZED.\n"
    "Product runtime, email, blockchain, security/load/restore tests: NOT RUN.\n"
    "No application implementation or database changes were performed by this documentation build.\n"
    "Git diff verification unavailable: this environment has no Git repository metadata.\n"
)
(OUTPUT / "VALIDATION_RESULTS.txt").write_text(results)


def inline(value):
    value = escape(value)
    value = re.sub(r"`([^`]+)`", r"<code>\1</code>", value)
    value = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", value)

    def link(match):
        label, target = match.groups()
        if target in FILES:
            return f'<a href="#{Path(target).stem.lower()}">{label}</a>'
        return f"{label} <small>({target})</small>"

    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", link, value)


def render(text):
    # A deliberately small Markdown renderer; no external scripts or resources.
    output, code, table = [], None, False
    for line in text.splitlines():
        if line.startswith("```"):
            if code is None:
                code = []
            else:
                output.append("<pre>" + escape("\n".join(code)) + "</pre>")
                code = None
            continue
        if code is not None:
            code.append(line)
            continue
        if line.startswith("|"):
            if re.match(r"^\|[\s:|\-]+\|$", line):
                continue
            if not table:
                output.append('<div class="table-scroll"><table>')
                table = True
            cells = line.strip("|").split("|")
            output.append("<tr>" + "".join("<td>" + inline(cell.strip()) + "</td>" for cell in cells) + "</tr>")
            continue
        if table:
            output.append("</table></div>")
            table = False
        if not line.strip():
            continue
        heading = re.match(r"^(#{1,6}) (.*)", line)
        if heading:
            level = min(len(heading[1]) + 1, 6)
            output.append(f"<h{level}>{inline(heading[2])}</h{level}>")
        elif line.startswith("- "):
            output.append('<p class="bullet">• ' + inline(line[2:]) + "</p>")
        else:
            output.append("<p>" + inline(line) + "</p>")
    if table:
        output.append("</table></div>")
    return "\n".join(output)


navigation = "".join(
    f'<a href="#{Path(name).stem.lower()}">{index}. {Path(name).stem.replace("_", " ").title()}</a>'
    for index, name in enumerate(FILES, 1)
)
sections = "".join(
    f'<section id="{Path(name).stem.lower()}">{render(texts[name])}</section>'
    for name in FILES
)
html = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Airdroplaunchpad.io — Phase 0 Review</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#142b48;background:#f4f7fc;font:16px/1.6 system-ui,sans-serif}
header{background:#123c7b;color:white;padding:44px max(24px,calc((100vw - 1160px)/2))}
h1{font-size:36px;line-height:1.15;margin:0 0 14px}header p{margin:8px 0;max-width:900px}
.badge{display:inline-block;background:#e7f0ff;color:#123c7b;font-size:13px;font-weight:700;padding:5px 12px;border-radius:4px}
main{max-width:1208px;margin:auto;padding:28px 24px}nav,section,.validation{background:white;border:1px solid #d7e1ef;border-radius:8px;padding:28px;margin:0 0 24px}
nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 24px}
a{color:#1459bc;text-underline-offset:3px}h2{font-size:27px;line-height:1.25;color:#123c7b;margin-top:0}
h3{font-size:21px;margin-top:30px}h4{font-size:18px}p{overflow-wrap:anywhere;margin:10px 0}.bullet{padding-left:14px}
.table-scroll{overflow:auto;margin:18px 0}table{border-collapse:collapse;width:100%;font-size:14px;min-width:650px}td{border:1px solid #d7e1ef;text-align:left;padding:10px;vertical-align:top}
tr:first-child{background:#edf4ff;font-weight:700}tr:nth-child(2n+3){background:#f8faff}
code{font-family:ui-monospace,monospace;background:#eef3f9;padding:1px 4px;font-size:.88em}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f0f5fc;padding:18px;font:12px/1.55 ui-monospace,monospace;border:1px solid #d7e1ef}
small{color:#536783}footer{padding:16px 0 36px;color:#536783}
@media(max-width:700px){main{padding:14px}nav,section,.validation{padding:18px}nav{grid-template-columns:1fr}h1{font-size:28px}h2{font-size:23px}}
@media print{body{background:white;font-size:10pt}header{background:white;color:#123c7b;padding:0 0 20px}main{padding:0}section{break-before:page;border:0;padding:0}nav{border:0}table{min-width:0;font-size:8pt}.table-scroll{overflow:visible}a{color:inherit}pre{font-size:8pt}}
</style><header><h1>Airdroplaunchpad.io</h1>
<p>Phase 0 · Requirements and architecture review package</p>
<p class="badge">ACCEPTED · Baseline only · No application implementation</p>
<p>All nine baseline documents, the delivery report and structural validation results. Technical choices remain proposals; open financial and hosting decisions are not approved by this package.</p></header>
<main><nav aria-label="Documents">""" + navigation + """<a href="#validation">Validation results</a></nav>""" + sections + """
<section id="validation"><h2>Documentation validation results</h2><pre>""" + escape(results) + """</pre>
<p>Diagrams are included as editable Mermaid source. This self-contained review copy uses no remote resources. Application behavior has not been tested or implemented.</p></section>
<footer>Phase 0 documentation accepted on 2026-11-27. Pending decisions remain open. Later phases require separate authorization.</footer></main></html>"""
(OUTPUT / "Airdroplaunchpad-Phase-0-Review.html").write_text(html)
print(f"{len(checks)} structural checks passed.")
print(f"Review copy: {OUTPUT.relative_to(ROOT) / 'Airdroplaunchpad-Phase-0-Review.html'}")
print(f"Validation: {OUTPUT.relative_to(ROOT) / 'VALIDATION_RESULTS.txt'}")
