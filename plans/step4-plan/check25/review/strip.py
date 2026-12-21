import sys, re, html
from html.parser import HTMLParser
src = open(sys.argv[1], encoding='utf-8').read()
class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out=[]; self.skip=0; self.titles=[]; self.intitle=False; self.svg=0; self.buf=''
    def handle_starttag(self, tag, attrs):
        if tag in ('script','style'): self.skip+=1
        if tag=='svg': self.svg+=1
        if tag=='title' and self.svg: self.intitle=True; self.buf=''
        if tag in ('p','div','li','tr','h1','h2','h3','h4','h5','br','section','details','summary','table','dt','dd','figure','figcaption'):
            self.out.append('\n')
        if tag in ('td','th'): self.out.append(' | ')
    def handle_endtag(self, tag):
        if tag in ('script','style'): self.skip-=1
        if tag=='svg': self.svg-=1
        if tag=='title' and self.intitle:
            self.intitle=False; self.titles.append(self.buf.strip())
        if tag in ('p','div','li','tr','h1','h2','h3','h4','h5','section','summary','dt','dd'):
            self.out.append('\n')
    def handle_data(self, d):
        if self.skip: return
        if self.intitle: self.buf+=d; return
        self.out.append(d)
p=P(); p.feed(src)
txt=''.join(p.out)
txt=re.sub(r'[ \t]+',' ',txt)
txt=re.sub(r'\n\s*\n+','\n',txt)
open(sys.argv[2],'w').write(txt)
open(sys.argv[3],'w').write('\n'.join(f'[{i}] {t}' for i,t in enumerate(p.titles)))
print(len(txt.splitlines()), len(p.titles))
