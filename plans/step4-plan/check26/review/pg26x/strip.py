import sys, re
from html.parser import HTMLParser
src = open(sys.argv[1], encoding='utf-8').read()
BLOCK=('p','div','li','tr','h1','h2','h3','h4','h5','br','section','details','summary','table','dt','dd','figcaption','header','footer','article','ul','ol')
class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out=[]; self.skip=0; self.titles=[]; self.intitle=False; self.svgdepth=0; self.buf=''
    def handle_starttag(self, tag, attrs):
        if tag in ('script','style'): self.skip+=1
        if tag=='svg': self.svgdepth+=1
        if tag=='title' and self.svgdepth>0: self.intitle=True; self.buf=''
        if tag in BLOCK: self.out.append('\n')
        if tag in ('td','th'): self.out.append(' | ')
        if tag in ('span','b','strong','em','a','code'): self.out.append('')
        for k,v in attrs:
            if k in ('title','aria-label') and v: self.out.append(' [@%s:%s] '%(k,v))
    def handle_endtag(self, tag):
        if tag in ('script','style'): self.skip-=1
        if tag=='svg': self.svgdepth-=1
        if tag=='title' and self.intitle:
            self.intitle=False; self.titles.append(self.buf.strip()); self.out.append(' [SVG-TITLE: %s] '%self.buf.strip())
        if tag in BLOCK: self.out.append('\n')
    def handle_data(self, d):
        if self.skip: return
        if self.intitle: self.buf+=d; return
        self.out.append(d)
p=P(); p.feed(src)
txt=''.join(p.out)
txt=re.sub(r'[ \t]+',' ',txt)
txt=re.sub(r'\n\s*\n+','\n',txt)
open(sys.argv[2],'w').write(txt)
open(sys.argv[3],'w').write('\n'.join(p.titles))
print(len(txt), len(p.titles), txt.count('\n'))
