import sys, re, html
from html.parser import HTMLParser
src=open(sys.argv[1],encoding='utf-8').read()
class P(HTMLParser):
    def __init__(s):
        super().__init__(convert_charrefs=True); s.out=[]; s.skip=0; s.intitle=False; s.titles=[]; s.svg=0
    def handle_starttag(s,t,a):
        if t in ('script','style'): s.skip+=1
        if t=='svg': s.svg+=1
        if t=='title' and s.svg: s.intitle=True; s.titles.append('')
        if t in ('p','div','li','tr','h1','h2','h3','h4','h5','section','br','details','summary','table','article','header','footer','dt','dd','ul','ol','figcaption'): s.out.append('\n')
        if t in ('td','th'): s.out.append(' | ')
    def handle_endtag(s,t):
        if t in ('script','style'): s.skip-=1
        if t=='svg': s.svg-=1
        if t=='title': s.intitle=False
        if t in ('p','div','li','tr','h1','h2','h3','h4','h5','section','summary','dd','dt'): s.out.append('\n')
    def handle_data(s,d):
        if s.skip: return
        if s.intitle and s.svg: s.titles[-1]+=d; s.out.append('[SVGTITLE: '+d+']'); return
        s.out.append(d)
p=P(); p.feed(src)
txt=''.join(p.out)
txt=re.sub(r'[ \t]+',' ',txt)
txt=re.sub(r'\n\s*\n+','\n',txt)
open(sys.argv[2],'w').write(txt)
open(sys.argv[3],'w').write('\n'.join(p.titles))
print(len(txt.splitlines()), len(p.titles))
