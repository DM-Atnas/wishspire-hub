"""Embed the canonical theme in sandboxed frames for both file:// and HTTPS."""
from pathlib import Path
import re
import argparse

parser=argparse.ArgumentParser()
parser.add_argument("--check",action="store_true")
args=parser.parse_args()
root=Path(__file__).resolve().parent
css=(root/"wishspire-theme.css").read_text()
pattern=r"<!-- WISHSPIRE_THEME_EMBED_BEGIN -->\n<style>\n[\s\S]*?</style>\n<!-- WISHSPIRE_THEME_EMBED_END -->"
block="<!-- WISHSPIRE_THEME_EMBED_BEGIN -->\n<style>\n"+css+"</style>\n<!-- WISHSPIRE_THEME_EMBED_END -->"
for name in ("journal.html","hall.html"):
    path=root/name
    old=path.read_text()
    new,count=re.subn(pattern,lambda _:block,old)
    if count!=1:
        raise SystemExit(f"{name}: expected one theme embed")
    if args.check and old!=new:
        raise SystemExit(f"{name}: theme is outdated")
    if not args.check and old!=new:
        path.write_text(new)
    print(f"{name}: theme matches")
