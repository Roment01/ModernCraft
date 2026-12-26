#!/usr/bin/env python3
"""Сборка ModernCraft в один файл dist/index.html (его и кладут в ZIP для APK).

  python3 tools/gen_sounds.py     # один раз: синтез звуков -> tools/out/*.ogg
  python3 tools/build.py          # сборка -> dist/index.html

Без папки tools/out игра тоже собирается, просто без звука.
"""
import base64, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
src, snd, dist = root / 'src', root / 'tools' / 'out', root / 'dist'

html = (src / 'index.html').read_text('utf-8')
parts = sorted((src / 'js').glob('*.js'))
body = ''.join(p.read_text('utf-8') for p in parts)
game = '<script>\n(() => {\n' + body + '})();\n</script>'

oggs = sorted(snd.glob('*.ogg')) if snd.is_dir() else []
if oggs:
    items = ',\n'.join('%s:"%s"' % (p.stem, base64.b64encode(p.read_bytes()).decode()) for p in oggs)
    audio = ('<script>/* Звуки и музыка (OGG Vorbis, base64), собраны tools/build.py */\n'
             'window.MC_SND={' + items + '};</script>\n')
else:
    audio = ''
    print('Внимание: tools/out пуст, сборка без звука (сначала tools/gen_sounds.py)', file=sys.stderr)

for marker, text in (('<!--MC_SND-->', audio), ('<!--MC_GAME-->', game)):
    if marker not in html:
        sys.exit('в src/index.html нет метки ' + marker)
    html = html.replace(marker, text)

dist.mkdir(exist_ok=True)
(dist / 'index.html').write_text(html, 'utf-8')
print('dist/index.html: %.0f КБ, звуков: %d' % (len(html.encode()) / 1024, len(oggs)))
