"""Build the portable HTML file from the app's local ES modules, using Python 3."""
import base64
from pathlib import Path
import re

BASE = Path(__file__).resolve().parent
DOCS = BASE / 'docs'


def module(name):
    source = (DOCS / (name + '.mjs')).read_text(encoding='utf-8')
    # These six modules use named imports, with dependencies listed first below.
    source = re.sub(r"^import (\{[^}]+\}) from '\./(\w+)\.mjs'$",
                    r"const \1 = modules.\2", source, flags=re.M)
    exports = re.findall(r'^export (?:async )?(?:function|class|const) (\w+)', source, re.M)
    source = re.sub(r'^export ', '', source, flags=re.M)
    if re.search(r'^(?:export|import)\s|</script', source, re.M | re.I):
        raise ValueError('Unsupported syntax in ' + name)
    return 'modules.' + name + ' = (()=>{\n' + source + '\nreturn {' + ','.join(exports) + '}\n})();\n'


def build():
    html = (DOCS / 'index.html').read_text(encoding='utf-8')
    css = (DOCS / 'style.css').read_text(encoding='utf-8')
    icon = base64.b64encode((DOCS / 'logo.svg').read_bytes()).decode()
    scripts = 'const modules = {};\n' + ''.join(module(n) for n in
        ('analysis', 'browser', 'score', 'review', 'lab', 'app'))
    html = html.replace('./logo.svg', 'data:image/svg+xml;base64,' + icon)
    html = html.replace('<link rel="stylesheet" href="./style.css">', '<style>' + css + '</style>')
    html = html.replace('<script type="module" src="./app.mjs"></script>',
                        '<script type="module">' + scripts + '</script>')
    return html


if __name__ == '__main__':
    (BASE / 'RallyGrade.html').write_bytes(build().encode('utf-8'))
