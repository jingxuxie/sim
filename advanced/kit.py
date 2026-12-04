"""Geometry for the advanced instruments. Author in mm and degrees; MJCF uses SI."""
import json
import os
from pathlib import Path
import sys

import numpy as np
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
OPTICS = HERE.parent / "optics"
sys.path.insert(0, str(OPTICS))
from bench import Bench, Body, fmt, scale, O, q

# Optional source files are only needed to regenerate models that incorporate open CAD.
REFS = Path(os.environ.get("ADVANCED_REFS", HERE.parents[2]/"images"/"advanced_instruments"))
SCENES = {
    "dilution": ("fridges", "Dilution refrigerator", "Side wiring · shielded sample carrier"),
    "modular": ("stm", "Modular STM", "4 K · 9 T · vacuum & desktop docks"),
    "transport": ("measurement", "Transport cryostat", "9 T · keyed sample puck"),
    "squid": ("fridges", "Scanning SQUID", "Magnetic microscopy · dilution insert"),
    "ltstm": ("stm", "Low-temperature STM", "Suspended head · six-slot carousel"),
    "atom": ("measurement", "Titanium atom probe", "Load lock · buffer · analysis chamber"),
    "loader": ("fridges", "Bottom-loading fridge", "Dilution refrigerator · sample exchange cart"),
}

class Scene(Bench):
    def __init__(self, key):
        super().__init__(key)
        self.materials = json.loads((OPTICS/'materials.json').read_text())
        self.views, self.tasks, self.gates, self.layers = [], [], [], []
        self.notes = []
        self.powered = set()
        self.robot = (0,-450,1000)

    def base(self, name='lab', pos=O, yaw=0):
        return self.add(dict(id=name, title=name.replace('_',' '), kind='instrument', pos=list(pos), yaw=yaw))

    def layer(self, name, hide=(), note='', static=False, pose=None):
        self.layers.append(dict(name=name,hide=list(hide),note=note,static=static,pose=pose))

    def view(self, name, eye, target, hide=(), layer=None, section=None):
        self.views.append(dict(name=name,eye=eye,target=target,hide=list(hide),
                               layer=layer,section=section))

    def material(self, name, color, metallic, roughness, opacity=1.):
        self.materials[name] = [color,metallic,roughness,opacity]
        return name

    def motor(self, joint):
        self.powered.add(joint)

    def task(self, slug, title, goal, steps, start=None, view=None, robot=None):
        self.tasks.append(dict(id=self.id+'.'+slug,title=title,goal=goal,
            steps=[dict(label=label,target=target) for label,target in steps],
            start=start or {},view=view,robot=robot))

    def gate(self, joint, conditions, reason):
        self.gates.append(dict(joint=joint,any=[conditions] if isinstance(conditions,dict) else conditions,reason=reason))

    def cad(self, body, path, mat, pos=O, rot=O, center=True):
        from cad import triangles
        vertices, faces = triangles(REFS / path)
        if center:
            vertices=vertices-.5*(vertices.min(axis=0)+vertices.max(axis=0))
        verts=np.round(vertices,5).tolist()
        body.part(["mesh",verts,faces.tolist()],pos,rot,mat)
        return body

    def spec(self):
        spec = super().spec()
        spec.update(title=SCENES[self.id][1],subtitle=SCENES[self.id][2],materials=self.materials,
                    tasks=self.tasks,views=self.views,layers=self.layers,gates=self.gates,
                    robot=self.robot,notes=self.notes)
        for j in spec['joints']:
            j['powered'] = j['id'] in self.powered
            j['scale'] = scale(j['kind'])
            j.setdefault('speed', min(800 if j['kind']=='slide' else 1080, 1.6*(j['hi']-j['lo'])))
        for t in self.tasks:
            if not t['robot']: t['robot']=self.robot
            if not t['view']: t['view']=self.views[0]['name']
        return spec
