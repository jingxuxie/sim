"""Package the rendered gallery, local native models and task catalog."""
from pathlib import Path
import json
from html import escape
from PIL import Image
from kit import SCENES, HERE
from env import read, with_visuals

hero=dict(ldsl=1,rutgers=0,dynacool=0,squid=1,omicron=1,openstm=1,oxcart=1,fse=1)
def gallery(root):
    cards=[]
    tasks=[]
    for key in SCENES:
        s=read(key)
        for t in s['tasks']:tasks.append(dict(scene=key,**t))
        names=[]
        for file in sorted((root/key).glob(key+'-*.jpg')):
            i=int(file.stem.rsplit('-',1)[1]);names.append(str(i))
            with Image.open(file) as im:
                im.save(HERE/'data'/file.name,quality=91,optimize=True)
                if i==hero[key]:
                    im.thumbnail((560,400),Image.Resampling.LANCZOS)
                    im.save(HERE/'data'/(key+'-preview.jpg'),quality=86,optimize=True)
        assert str(hero[key]) in names
        title=escape(s["title"])
        cards.append(f'<a class="card" data-key="{key}" data-stills="{",".join(names)}" href="./?scene={key}">'
             f'<img loading="lazy" src="./data/{key}-preview.jpg" alt="{title}" width="560" height="400">'
             f'<div class="caption"><div class="tag">{len(s["tasks"])} tasks · live physics</div><h2>{title}</h2>'
             f'<p>{escape(s["subtitle"])}</p></div></a>')
    for path,prefix in [(HERE/'index.html','./'),(HERE.parent/'index.html','./advanced/')]:
        html=path.read_text()
        begin,end='<!-- advanced cards -->','<!-- /advanced cards -->'
        assert html.count(begin)==html.count(end)==1,path
        body='\n'.join(cards).replace('="./','="'+prefix)
        path.write_text(html.split(begin)[0]+begin+'\n'+body+'\n'+end+html.split(end)[1])
    (HERE/'tasks.json').write_text(json.dumps(tasks,indent=2,ensure_ascii=False)+'\n')

def native(root):
    import mujoco
    for key in SCENES:
        s=read(key)
        folder=root/key
        folder.mkdir(exist_ok=True,parents=True)
        xml=with_visuals(s,s['xml'])
        m=mujoco.MjModel.from_xml_string(xml)
        print(key,m.ngeom,'geometries',m.njnt,'joints')
        (folder/(key+'.xml')).write_text(xml)
        (folder/'tasks.json').write_text(json.dumps(s['tasks'],indent=2,ensure_ascii=False)+'\n')

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('out',type=Path)
    p.add_argument('--gallery',action='store_true')
    a=p.parse_args()
    if a.gallery:gallery(a.out)
    native(a.out)
