"""Guards for the static page: cache-busting and a strict CSP."""

import re
from pathlib import Path

HTML = (Path(__file__).parent.parent / "site" / "index.html").read_text(encoding="utf-8")


def test_own_assets_are_version_stamped():
    # GitHub Pages lets browsers cache files for 10 minutes. Without a version in the URL a returning
    # visitor can get new HTML with old JavaScript, and search silently breaks.
    refs = re.findall(r'(?:src|href)="((?:app|nearby|style)\.(?:js|css)[^"]*)"', HTML)
    assert sorted(r.split("?")[0] for r in refs) == ["app.js", "nearby.js", "style.css"]
    assert all(r.endswith("?v=__BUILD__") for r in refs), refs


def test_csp_is_strict():
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', HTML).group(1)
    assert "unsafe-inline" not in csp and "unsafe-eval" not in csp
    assert "script-src 'self'" in csp
    assert "form-action 'none'" in csp  # a search must never be submitted as a URL with the address in it
    assert "object-src 'none'" in csp


def test_no_inline_scripts_or_handlers():
    assert not re.search(r"<script(?![^>]*\bsrc=)", HTML)
    assert not re.search(r"\son[a-z]+=", HTML)
