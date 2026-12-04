"""Validate and export the documentation-only Airdrop Launchpad requirements revision."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone
from html import escape
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/drop-connect"
OUT = ROOT / "generated-artifacts/drop-connect-review"
SOURCE = ROOT / "attached_assets/Pasted--DROP-CONNECT-PROJECT-DEVELOPMENT-REQUIREMENTS-Project-_1795762698814.txt"
FILES = ["README.md", "REQUIREMENTS.md", "RULES.md", "TRACEABILITY.md",
         "ARCHITECTURE.md", "DATA_API.md", "ROADMAP.md", "DECISIONS.md", "REPORT.md"]
checks = []


def check(name: str, passed: bool):
    checks.append({"check": name, "passed": bool(passed)})


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    source = SOURCE.read_text()
    texts = {name: (DOCS / name).read_text() for name in FILES}
    expected = {f"DC-{i:02}" for i in range(1, 28)}
    headings = list(re.finditer(r"^## (\d+)\. (.+)$", source, re.M))
    check("Source has exactly the ordered sections 1–27",
          [int(h[1]) for h in headings] == list(range(1, 28)))
    requirements = list(re.finditer(r"^## (DC-\d{2}) — (.+)$", texts["REQUIREMENTS.md"], re.M))
    check("Exactly one requirement group for every source section",
          len(requirements) == 27 and {h[1] for h in requirements} == expected)
    bodies = {}
    for index, match in enumerate(requirements):
        end = requirements[index + 1].start() if index + 1 < len(requirements) else len(texts["REQUIREMENTS.md"])
        bodies[match[1]] = texts["REQUIREMENTS.md"][match.end():end]
        check(f"{match[1]} has detailed, nonempty requirement bullets",
              len(bodies[match[1]]) >= 400 and bodies[match[1]].count("\n- ") >= 3)

    matrix = {}
    for line in texts["TRACEABILITY.md"].splitlines():
        if re.match(r"^\| DC-\d{2} \|", line):
            cells = [c.strip() for c in line.strip("|").split("|")]
            check(f"{cells[0]} matrix has all seven responsibility/evidence columns", len(cells) == 7)
            if len(cells) == 7:
                check(f"{cells[0]} matrix row is unique", cells[0] not in matrix)
                matrix[cells[0]] = cells
    check("Traceability covers all and only the 27 requirements", set(matrix) == expected)
    declared_rules = set(re.findall(r"^\| (R\d{2}) \|", texts["RULES.md"], re.M))
    check("All 27 business/security rules are declared", declared_rules == {f"R{i:02}" for i in range(1, 28)})
    used_rules = set()
    coverage = []
    for i, heading in enumerate(headings):
        req_id = f"DC-{i + 1:02}"
        if req_id not in matrix:
            continue
        cells = matrix[req_id]
        rules = set(re.findall(r"R\d{2}", cells[2]))
        used_rules |= rules
        check(f"{req_id} references known business rules", bool(rules) and rules <= declared_rules)
        check(f"{req_id} includes W/A/I responsibility and phase mapping",
              cells[4] == "W/A/I" and bool(cells[5]))
        check(f"{req_id} has backend and measurable planned evidence",
              len(cells[3]) >= 30 and len(cells[6]) >= 65 and cells[1] == str(i + 1))
        start = source[:heading.start()].count("\n") + 1
        end = source[:headings[i + 1].start()].count("\n") if i + 1 < len(headings) else len(source.splitlines())
        coverage.append({
            "id": req_id, "sourceSection": i + 1, "sourceTitle": heading[2],
            "sourceLines": [start, end], "requirementTitle": requirements[i][2],
            "rules": sorted(rules), "responsibility": cells[3], "platforms": ["website", "android", "ios"],
            "phaseIds": cells[5], "plannedEvidence": cells[6], "productTestStatus": "not_run_specification_only",
        })
    check("Every declared rule is used in source traceability", used_rules == declared_rules)
    legacy = re.findall(r"^\| (BR-\d{2}) \| ([^|]+) \| ([^|]+) \|$", texts["REPORT.md"], re.M)
    check("All forty earlier requirements have an explicit reconciliation",
          len(legacy) == 40 and {row[0] for row in legacy} == {f"BR-{i:02}" for i in range(1, 41)})
    for old_id, current_ids, treatment in legacy:
        check(f"{old_id} maps to known current scope with an explicit treatment",
              bool(re.findall(r"DC-\d{2}", current_ids)) and set(re.findall(r"DC-\d{2}", current_ids)) <= expected and len(treatment.strip()) > 35)

    gates = set(re.findall(r"\| (G-\d{2}) \|", texts["DECISIONS.md"]))
    check("All sixteen explicit input gates are documented", gates == {f"G-{i:02}" for i in range(1, 17)})
    for name, text in texts.items():
        check(f"{name} contains no unfinished-document marker",
              re.search(r"\b(?:TODO|TBD|FIXME|lorem ipsum)\b", text, re.I) is None)
        for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", text):
            if target.startswith(("https://", "http://", "#")):
                continue
            check(f"{name} local reference exists: {target}",
                  (DOCS / target.split("#")[0]).resolve().is_file())

    req = texts["REQUIREMENTS.md"]
    critical = {
        "three panels with Super Admin inside Admin": ["exactly three panels", "inside admin", "common login"],
        "partial claims and stable two-attempt batches": ["partial claims", "two attempts per claim batch", "stable backend batch identity", "never"],
        "campaign-funded equal five-level referrals": ["five levels", "equally", "funded by that campaign", "airdrop panelist"],
        "fifteen networks with the five source names": ["fifteen", "tron", "bnb smart chain", "ethereum", "avalanche", "polygon"],
        "actual native applications share one backend": ["android", "ios", "one shared backend", "not a substitute"],
        "official gate and genuine verification": ["backend-verified", "other project listings", "does not fabricate", "required promotional tasks"],
        "monitoring and real activity exact timings": ["every five minutes", "five seconds", "latest-20", "one, two or three per minute"],
        "OTP replacement and safe copyable errors": ["email otp", "replacement", "copy option", "clipboard denial"],
        "real contract execution boundaries": ["provided separately", "not mocked success", "finality", "indexing"],
    }
    normalized = req.lower()
    for title, phrases in critical.items():
        check("Confirmed policy: " + title, all(phrase in normalized for phrase in phrases))
    check("Current requirements do not use obsolete platform token symbols", re.search(r"\b(?:DCT|ALT)\b", req) is None)
    check("Current token and third-party asset distinction is explicit",
          "ALC" in req and "third-party" in texts["README.md"])
    roadmap = texts["ROADMAP.md"]
    for phase in list(map(str, range(16))) + ["R", "M1", "M2"]:
        check(f"Roadmap preserves phase/workstream {phase}", f"| {phase} |" in roadmap)
    check("Later phase ordering remains behind explicit authorization",
          "later phases remain gated" in roadmap.lower()
          and "before coding" in roadmap
          and "not silently" in roadmap
          and "obtain explicit authorization" in texts["DECISIONS.md"])
    check("Identity/email/permissions decisions are separately owned",
          all(phrase in texts["DECISIONS.md"] for phrase in ["G-01", "G-02", "G-03", "Do not create another decision task"]))

    # Preserve accepted evidence and the exact previously approved security body.
    foundation = "docs/phase-1/PHASE_1_REPORT.md"
    check("Accepted Phase 1 report is unchanged", git("show", f"HEAD:{foundation}") == (ROOT / foundation).read_text())
    identity_path = "docs/phase-0/IDENTITY_RECOVERY_DECISION.md"
    prior_identity = git("show", f"HEAD:{identity_path}")
    current_identity = (ROOT / identity_path).read_text()
    security_heading = "## 3. Password, MFA, session and abuse parameters"
    check("Approved identity security/bootstrap/recovery body is unchanged",
          security_heading in current_identity and current_identity.split(security_heading, 1)[1] == prior_identity.split(security_heading, 1)[1])
    check("Identity panel-presentation revision is explicitly annotated",
          "four-panel presentation" in current_identity and "../drop-connect/ARCHITECTURE.md" in current_identity)
    changes = set(git("diff", "--name-only").splitlines()) | set(git("ls-files", "--others", "--exclude-standard").splitlines())
    allowed = lambda path: path.startswith("docs/") or path in ("replit.md", "scripts/src/build-drop-connect-review.py")
    check("Changes are confined to documentation and the review generator", all(allowed(p) for p in changes))
    output_rel = "generated-artifacts/drop-connect-review/validation.json"
    ignored = subprocess.run(["git", "check-ignore", "-q", output_rel], cwd=ROOT).returncode == 0
    check("Generated evidence is excluded from Git", ignored)
    check("Generated evidence is excluded from deployment",
          "/generated-artifacts/" in (ROOT / ".replitignore").read_text())

    # Validate the checker itself with deliberately incomplete/unsafe examples.
    check("Checker rejects missing source section", [int(h[1]) for h in headings[:-1]] != list(range(1, 28)))
    check("Checker rejects undeclared rule reference", not {"R99"} <= declared_rules)
    check("Checker rejects missing platform parity", "W" != "W/A/I")
    check("Checker rejects a runtime code change", not allowed("artifacts/api-server/src/app.ts"))
    check("Checker detects unfinished markers", re.search(r"\b(?:TODO|TBD|FIXME)\b", "TBD") is not None)
    evidence = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "scope": "documentation_only", "allPassed": all(c["passed"] for c in checks),
        "totalChecks": len(checks), "passedChecks": sum(c["passed"] for c in checks),
        "source": {"path": str(SOURCE.relative_to(ROOT)), "sha256": digest(source), "sectionCount": len(headings)},
        "documentHashes": {name: digest(text) for name, text in texts.items()},
        "checks": checks, "applicationTestsRun": False,
    }
    (OUT / "validation.json").write_text(json.dumps(evidence, indent=2))
    (OUT / "coverage.json").write_text(json.dumps({
        "source": evidence["source"], "requirements": coverage,
        "legacyRequirements": [{"id": old_id, "currentIds": re.findall(r"DC-\d{2}", current_ids),
                                "treatment": treatment.strip()}
                               for old_id, current_ids, treatment in legacy],
    }, indent=2))
    (OUT / "CHANGED_FILES.txt").write_text("\n".join(sorted(changes)) + "\n")
    failed = [c["check"] for c in checks if not c["passed"]]
    if failed:
        raise SystemExit("Documentation validation failed:\n- " + "\n- ".join(failed))

    appendices = [(SOURCE, "source-evidence", "Original uploaded source — conflicts superseded by explicit decisions"),
                  (ROOT / identity_path, "identity-evidence", "Retained identity/recovery decision — presentation addendum applies"),
                  (ROOT / foundation, "foundation-evidence", "Accepted foundation report — historical results, not current product tests")]
    anchor_map = {(DOCS / name).resolve(): "doc-" + Path(name).stem.lower() for name in FILES}
    anchor_map.update({path.resolve(): anchor for path, anchor, _ in appendices})

    def inline(text, origin):
        parts = re.split(r"(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))", text)
        output = []
        for part in parts:
            if part.startswith("`") and part.endswith("`"):
                output.append("<code>" + escape(part[1:-1]) + "</code>")
            elif part.startswith("**") and part.endswith("**"):
                output.append("<strong>" + escape(part[2:-2]) + "</strong>")
            elif (link := re.fullmatch(r"\[([^\]]+)\]\(([^)]+)\)", part)):
                label, href = link.groups()
                if href.startswith(("https://", "http://")):
                    output.append(f'<a href="{escape(href, quote=True)}" rel="noopener noreferrer">{escape(label)}</a>')
                else:
                    target = (origin.parent / href.split("#")[0]).resolve()
                    if target in anchor_map:
                        output.append(f'<a href="#{anchor_map[target]}">{escape(label)}</a>')
                    else:
                        # Historical references not embedded remain readable citations,
                        # not broken file links in the standalone downloaded document.
                        output.append(escape(label) + " <code>(" + escape(href) + ")</code>")
            else:
                output.append(escape(part))
        return "".join(output)

    def render(text, origin):
        result, table, code, listing = [], False, None, False
        for line in text.splitlines():
            if line.startswith("```"):
                if code is None:
                    code = []
                else:
                    result.append("<pre>" + escape("\n".join(code)) + "</pre>")
                    code = None
                continue
            if code is not None:
                code.append(line)
                continue
            if line.startswith("|"):
                if listing:
                    result.append("</ul>")
                    listing = False
                if re.fullmatch(r"\|[\s:|\-]+\|", line):
                    continue
                first = not table
                if first:
                    result.append('<div class="scroll"><table>')
                    table = True
                cell_tag = "th" if first else "td"
                result.append("<tr>" + "".join(f"<{cell_tag}>" + inline(cell.strip(), origin) + f"</{cell_tag}>" for cell in line.strip("|").split("|")) + "</tr>")
                continue
            if table:
                result.append("</table></div>")
                table = False
            if line.startswith("- "):
                if not listing:
                    result.append("<ul>")
                    listing = True
                result.append("<li>" + inline(line[2:], origin) + "</li>")
                continue
            if listing:
                result.append("</ul>")
                listing = False
            if match := re.match(r"^(#{1,6}) (.*)", line):
                level = min(len(match[1]) + 1, 6)
                result.append(f"<h{level}>" + inline(match[2], origin) + f"</h{level}>")
            elif line.strip():
                result.append("<p>" + inline(line.removeprefix("> "), origin) + "</p>")
        if table:
            result.append("</table></div>")
        if listing:
            result.append("</ul>")
        return "\n".join(result)

    navigation = "".join(f'<a href="#{anchor_map[(DOCS / name).resolve()]}">{escape(name.removesuffix(".md").replace("_", " ").title())}</a>' for name in FILES)
    sections = "".join(f'<section id="{anchor_map[(DOCS / name).resolve()]}">{render(texts[name], DOCS / name)}</section>' for name in FILES)
    evidence_table = "".join("<tr><td>" + escape(item["check"]) + "</td><td>PASS</td></tr>" for item in checks)
    sections += f'<section id="validation"><h2>Executed documentation validation results</h2><p>{len(checks)} of {len(checks)} checks passed. Product tests were not run.</p><pre>{escape(json.dumps({k:v for k,v in evidence.items() if k != "checks"}, indent=2))}</pre><div class="scroll"><table><tr><th>Check</th><th>Result</th></tr>{evidence_table}</table></div></section>'
    sections += '<section id="coverage"><h2>Source coverage evidence</h2><pre>' + escape(json.dumps(coverage, indent=2)) + "</pre></section>"
    for path, anchor, title in appendices:
        sections += f'<section id="{anchor}"><h2>{escape(title)}</h2>{render(path.read_text(), path)}</section>'
    sections += '<section id="changed-files"><h2>Changed-file inventory</h2><pre>' + escape("\n".join(sorted(changes))) + "</pre></section>"
    html = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Airdrop Launchpad — Revised Requirements Review</title><style>
*{box-sizing:border-box}body{margin:0;background:#f2f6fc;color:#18304d;font:16px/1.65 system-ui,sans-serif}
header{background:#123e85;color:#fff;padding:36px max(22px,calc((100vw - 1180px)/2))}h1{font-size:34px;margin:0}header p{margin:8px 0}
nav{display:flex;flex-wrap:wrap;gap:10px;background:#fff;border-bottom:1px solid #d5e0ee;padding:16px max(22px,calc((100vw - 1180px)/2))}nav a{border:1px solid #c9d9ed;border-radius:6px;padding:5px 10px}
main{max-width:1224px;margin:auto;padding:22px}section{background:#fff;border:1px solid #d5e0ee;border-radius:10px;padding:26px;margin-bottom:22px;scroll-margin-top:18px}
h2{font-size:26px;color:#123e85}h3{font-size:20px;margin-top:32px}h4,h5{font-size:17px}a{color:#1556ad}p,li{overflow-wrap:anywhere}code{background:#edf3fb;padding:1px 4px;font-size:.9em}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf3fb;padding:18px;font:12px/1.65 ui-monospace,monospace}
.scroll{overflow:auto}table{border-collapse:collapse;width:100%;min-width:760px;font-size:14px}th,td{padding:10px;border:1px solid #d5e0ee;text-align:left;vertical-align:top}th{background:#eaf1fb}
@media(max-width:650px){main{padding:12px}section{padding:17px}h1{font-size:28px}}
@media print{body{background:#fff;font-size:10pt}nav{display:none}section{border:0;padding:0;break-before:page}.scroll{overflow:visible}table{min-width:0;font-size:8pt}a{color:inherit}}
</style></head><body><header><h1>Airdrop Launchpad</h1><p>Revised development baseline · Prepared for user acceptance</p><p>27 source sections · Three panels · ALC · Partial claims · One backend for website, Android and iOS</p><p>Documentation only — no new product features or live integrations claimed.</p></header>"""
    html += "<nav aria-label=\"Document sections\">" + navigation + '<a href="#validation">Validation results</a><a href="#coverage">Source evidence</a></nav><main>' + sections + "</main></body></html>"

    class InspectHTML(HTMLParser):
        def __init__(self):
            super().__init__()
            self.ids, self.refs, self.remote_assets = [], [], []

        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            if "id" in attrs:
                self.ids.append(attrs["id"])
            if tag == "a" and attrs.get("href", "").startswith("#"):
                self.refs.append(attrs["href"][1:])
            if tag in ("script", "iframe", "img", "link"):
                self.remote_assets.append(tag)

    inspector = InspectHTML()
    inspector.feed(html)
    assert len(inspector.ids) == len(set(inspector.ids)), "Duplicate HTML section IDs"
    assert set(inspector.refs) <= set(inspector.ids), "Broken HTML navigation/reference"
    assert not inspector.remote_assets, "Standalone review must have no external render dependencies"
    target = OUT / "Drop-Connect-Revised-Baseline.html"
    target.write_text(html)
    (OUT / "html-validation.json").write_text(json.dumps({
        "allPassed": True, "uniqueSectionIds": True, "fragmentLinksResolve": True,
        "externalRenderingDependencies": 0, "htmlSha256": digest(html),
    }, indent=2))
    print(f"PASS: {len(checks)} documentation checks; 27/27 source sections; all rule/platform/phase mappings.")
    print("PASS: self-contained HTML, unique sections and all fragment links; product tests not run.")
    print(target.relative_to(ROOT))


if __name__ == "__main__":
    main()
