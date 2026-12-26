"""Run after modifying media-gallery.js or media-gallery.css.
Embed only trusted static gallery assets in sandboxed frames for offline ZIP testing.
Does not change iframe sandbox settings or any campaign data.
"""
from pathlib import Path
import re
base=Path(__file__).resolve().parent
js=(base/'media-gallery.js').read_text()
css=(base/'media-gallery.css').read_text()
assert '</script' not in js.lower() and '</style' not in css.lower()
embedded='<!-- WISHSPIRE_MEDIA_EMBED_BEGIN -->\n<style>\n'+css+'</style>\n<script>\n'+js+'</script>\n<!-- WISHSPIRE_MEDIA_EMBED_END -->'
for name in ('journal.html','hall.html'):
 p=base/name;s=p.read_text()
 if '<!-- WISHSPIRE_MEDIA_EMBED_BEGIN -->' in s:
  s,n=re.subn(r'<!-- WISHSPIRE_MEDIA_EMBED_BEGIN -->.*?<!-- WISHSPIRE_MEDIA_EMBED_END -->',lambda _:embedded,s,flags=re.S)
 else:
  s,n=re.subn(r'<link rel="stylesheet" href="media-gallery\.css\?v=[^"]+"><script src="media-gallery\.js\?v=[^"]+"></script>',lambda _:embedded,s)
 assert n==1,(name,n)
 p.write_text(s)
