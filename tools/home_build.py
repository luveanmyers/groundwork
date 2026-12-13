"""Builds mockup/home-options.html from tools/home_tpl.html, dropping in the
locked logo (the dotted-S wordmark) from tools/brand_gen.py so the Home
mockups always show the current logo. Run from the repo root."""
import sys
sys.path.insert(0, "tools")
import brand_gen   # also regenerates the brand pages; harmless

html = open("tools/home_tpl.html").read()
html = html.replace("{{LOCKUP}}", brand_gen.wordmark("S")).replace("{{ICON}}", brand_gen.app_icon())
open("mockup/home-options.html", "w").write(html)
print("ok")
