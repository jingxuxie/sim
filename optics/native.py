"""Optional, self-contained visual MJCF for the optics workbenches.

Uses the same parts as the Blender and web views. Contact geoms remain in
group 3, normally hidden. Added geoms in group 2 contribute neither mass
nor contact. No robot, extra DOF, materials directory or engine plugin is
needed to load the exported XML.
"""
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation as Rot

from bench import fmt, loc, scale

FINISH = json.loads(Path(__file__).with_name("materials.json").read_text())


def rotation(wxyz):
    return Rot.from_quat(np.roll(wxyz, -1, axis=-1))


def quat(rot):
    return np.roll(rot.as_quat(), 1, axis=-1)


def ring_mesh(r, inside, h, n, top=None):
    """Revolve the ring walls or the side of a tapered/hexagonal cylinder."""
    a = np.arange(n)*2*np.pi/n
    profile = [(r,-h/2), (r if top is None else top,h/2)]
    if inside:
        profile.extend([(inside,h/2),(inside,-h/2)])
    verts = [(R*np.cos(t),R*np.sin(t),z) for R,z in profile for t in a]
    faces = []
    for j in range(4 if inside else 1):
        i,jj = j*n,((j+1) % len(profile))*n
        for k in range(n):
            b=(k+1)%n
            faces.extend([(i+k,i+b,jj+b),(i+k,jj+b,jj+k)])
    if not inside:
        for k in range(1,n-1):
            faces.extend([(0,k+1,k),(n,n+k,n+k+1)])
    return verts, faces


def coating_arc(r, inner, h, degrees):
    """Flat shaded annular arc without internal radial walls."""
    vertices,faces,normals=[],[],[]
    angles=np.deg2rad(np.linspace(-degrees,0,1+degrees//3))
    for side in (-1,1):
        # Keep front/back normals flat at each material boundary.
        for k,t in enumerate(angles):
            i=len(vertices)
            for d in ((r,inner) if side>0 else (inner,r)):
                vertices.append((d*np.cos(t),d*np.sin(t),side*h/2))
                normals.append((0,0,side))
            if k:faces.extend(((i-2,i,i+1),(i-2,i+1,i-1)))
    return vertices,faces,normals


def rounded_box(w,d,h,r):
    half = np.array([w,d,h])*.5
    r = min(r,.96*min(half))
    octant = np.array(np.indices((2,2,2))).reshape(3,-1).T
    points,normals = [],[]
    for sign in octant*2-1:
        for u in octant[1:]:
            n = sign*u/np.linalg.norm(u)
            points.append(sign*(half-r)+r*n)
            normals.append(n)
    vertices = np.array(points)
    hull = ConvexHull(vertices)
    p,q,t = np.moveaxis(vertices[hull.simplices],1,0)
    flipped = np.sum(np.cross(q-p,t-p)*hull.equations[:,:3],axis=1)<0
    faces = hull.simplices.copy()
    faces[flipped] = faces[flipped,::-1]
    return vertices,faces,normals


def cable(points,r,n):
    """Shape-preserving spline with transported cross sections."""
    p = np.array(points)
    k = np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
    t = np.interp(np.linspace(0,len(p)-1,(len(p)-1)*6+1),np.arange(len(p)),k)
    p = PchipInterpolator(k,p)(t)
    a = np.arange(n)*2*np.pi/n
    u = np.array([1.,0.,0.])
    verts,faces = [],[]
    for j,d in enumerate(np.gradient(p,axis=0)):
        z = d/np.linalg.norm(d)
        if abs(z@u)>.999:
            u = np.eye(3)[np.argmin(np.abs(z))]
        u = u-z*(z@u)
        u = u/np.linalg.norm(u)
        v = np.cross(z,u)
        verts.extend(p[j]+r*(np.outer(np.cos(a),u)+np.outer(np.sin(a),v)))
        if j:
            for i in range(n):
                l,m = j*n+i,j*n+(i+1)%n
                faces.extend([(l-n,m-n,m),(l-n,m,l)])
    for j in range(1,n-1):
        b=(len(p)-1)*n
        faces.extend([(0,j+1,j),(b,b+j,b+j+1)])
    return verts,faces


def lettering(text,w,h):
    """Embed labels as planar glyphs. No image asset paths in the MJCF."""
    from PIL import ImageFont
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf",20)
    except OSError:
        font = ImageFont.load_default()
    mask = font.getmask(text)
    W,H = mask.size
    rows = np.asarray(mask).reshape(H,W)>100
    factor = min(.96*w/W,.84*h/H)
    verts,faces = [],[]
    for j,row in enumerate(rows):
        runs = np.flatnonzero(np.diff(np.r_[False,row,False]))
        for left,right in runs.reshape(-1,2):
            b = len(verts)
            verts.extend(((x-W/2)*factor,(H/2-y)*factor,0)
                         for x,y in [(left,j),(left,j+1),(right,j+1),(right,j)])
            faces.extend([(b,b+1,b+2),(b,b+2,b+3)])
    return verts,faces


def holes(nx,ny):
    verts,faces = [],[]
    for i in range(nx):
        for j in range(ny):
            b = len(verts)
            for a in np.arange(12)*np.pi/6:
                verts.append((25*i+2.98*np.cos(a),25*j+2.98*np.sin(a),0))
            faces.extend((b,b+k,b+k+1) for k in range(1,11))
    return verts,faces


def visual_xml(spec,xml,labels=True,*,key_direction=".5 .35 -1"):
    """Add independent visual geoms and material/mesh assets to MJCF text.

    Iris blades and spectrometer slit details are baked at aligned start;
    use VisualMotion to follow those joints as the simulation runs.
    """
    tree = ET.fromstring(xml)
    nodes = {b.get("name"):b for b in tree.iter("body")}
    asset = tree.find("asset")
    materials,meshes = {},{}
    starts = {j["id"]:j["start"] for j in spec["joints"]}
    kinds = {c["id"]:c["kind"] for c in spec["components"]}
    sub = ET.SubElement

    def material(name):
        if name not in materials:
            tag = materials[name] = "finish_"+name.strip("#")
            rgb,metal,rough,*alpha = FINISH.get(name,(name,.25,.36))
            if name.startswith("nd"):
                if name.startswith("ndsector"):
                    i=int(name[8:])
                    od=.04+3.96*(i+.5)/90 if i<90 else 0.
                else:
                    od=float(name[2:])
                rgb,metal,rough=FINISH["ndgradient"]
                alpha=[1-.93*10**(-od/2.2)]
            if name.startswith("filter"):
                rgb = ("#a6d7df","#ebac44","#cd492f","#379dbf","#4aae91","#af5480")[int(name[6:])]
                metal,rough,alpha = .32,.07,[.55]
            rgba = [int(rgb[i:i+2],16)/255 for i in (1,3,5)]+[alpha[0] if alpha else 1]
            sub(asset,"material",name=tag,rgba=fmt(rgba),specular=str(.08+.6*metal),
                shininess=str((1-rough)**2),metallic=str(metal),roughness=str(rough))
        return materials[name]

    def mesh(key,generate,*args):
        if key not in meshes:
            tag = meshes[key] = "display_m"+str(len(meshes))
            vertices,faces,*normals = generate(*args)
            attrs = dict(vertex=fmt(.001*np.array(vertices).ravel()),face=fmt(np.asarray(faces).ravel()))
            if normals:
                attrs["normal"] = fmt(np.array(normals[0]).ravel())
            sub(asset,"mesh",name=tag,inertia="shell",**attrs)
        return dict(type="mesh",mesh=meshes[key])

    def bbox(w,d,h):
        return dict(type="box",size=fmt(.0005*np.array([w,d,h])))

    for b in spec["bodies"]:
        node = nodes[b["id"]]
        drive = b.get("driver")
        if drive:
            axis = np.asarray(drive["axis"])*drive["ratio"]*starts[drive["joint"]]
            turning = drive["kind"]=="hinge"
            R = Rot.from_rotvec(np.deg2rad(axis)) if turning else Rot.identity()
            t = np.zeros(3) if turning else axis
        def part(pos,ori,mat,shape):
            if drive:
                pos,ori = R.apply(pos)+t,quat(R*rotation(ori))
            sub(node,"geom",group="2",contype="0",conaffinity="0",mass="0",
                material=material(mat),**loc(pos,ori),**shape)
        for idx,p,q,mat in b["draw"]:
            if mat=="filter0":
                continue
            if mat.startswith("filter") and kinds[b["comp"]]=="nd_wheel":
                mat="nd"+str((0,.3,.6,1,2,3)[int(mat[6:])])
            kind,*a = spec["shapes"][idx]
            if mat=="ndgradient":
                # The standalone MJCF viewer lacks programmable shaders.
                # Reuse two meshes: a thin coated slice and the clear quadrant.
                for i in range(91):
                    span=3 if i<90 else 90
                    shape=mesh((idx,span,"coat"),coating_arc,*a[:3],span)
                    rotation_i=rotation(q)*Rot.from_rotvec([0,0,np.deg2rad(-3*i)])
                    part(p,quat(rotation_i),"ndsector"+str(i),shape)
                continue
            if kind=="box":
                w,d,h,r = a
                shape = mesh(idx,rounded_box,*a) if r else bbox(w,d,h)
                if mat in ("holes","blackholes"):
                    # Tiles of 8×8 tapped-hole marks, shared between boards.
                    origin = np.array(b["pos"])+p
                    half = np.array([w,d])/2
                    lo = np.ceil((origin[:2]-half+3)/25).astype(int)
                    hi = np.floor((origin[:2]+half-3)/25).astype(int)+1
                    for x in range(lo[0],hi[0],8):
                        for y in range(lo[1],hi[1],8):
                            tile = (min(8,hi[0]-x),min(8,hi[1]-y))
                            pt = (x*25-b["pos"][0],y*25-b["pos"][1],p[2]+h/2+.15)
                            part(pt,q,"rubber",mesh(tile,holes,*tile))
            elif kind=="cyl":
                r,h,top,n = a
                shape = (dict(type="cylinder",size=fmt([.001*r,.0005*h]))
                         if r==top and n>=12 else mesh(idx,ring_mesh,r,0,h,n,top))
            elif kind=="ring":
                shape = mesh(idx,ring_mesh,*a)
            elif kind=="cable":
                shape = mesh(idx,cable,*a)
            elif kind=="mesh":
                shape = mesh(idx,lambda:a)
            elif kind=="label":
                if not labels:
                    continue
                text,w,h,mat,bg = a
                if bg:
                    part(p,q,bg,bbox(w,h,.05))
                p = np.array(p)+rotation(q).apply([0,0,.10])
                shape = mesh(idx,lettering,text,w,h)
            else:
                raise ValueError("Unsupported visual shape: "+kind)
            part(p,q,mat,shape)
    if tree.find("visual") is None:
        vis = sub(tree,"visual")
        sub(vis,"global",offwidth="1200",offheight="900",azimuth="90",elevation="-54")
        sub(vis,"map",znear=".0006")
        sub(vis,"quality",numstacks="4",numslices="24",shadowsize="4096")
        sub(vis,"headlight",ambient=".35 .36 .38",diffuse=".25 .25 .25",specular=".16 .16 .15")
        sub(asset,"texture",name="lab.sky",type="skybox",builtin="gradient",
            rgb1=".82 .84 .85",rgb2=".37 .39 .40",width="128",height="768")
        world = tree.find("worldbody")
        sub(world,"light",name="lab.key",pos=".05 .02 3",dir=key_direction,directional="true",
            castshadow="true",diffuse=".44 .42 .39",specular=".39 .38 .37")
        sub(world,"light",name="lab.fill",pos="4 3 1",dir="-.8 -.5 -.5",directional="true",
            castshadow="false",diffuse=".25 .29 .33",specular=".29 .36 .4")
    return ET.tostring(tree,encoding="unicode")


class VisualMotion:
    """Tie massless leaf and slit details to measured q, not servo targets."""
    def __init__(self,spec,model):
        self.m = model
        ids,addresses,starts,turns,slides = [],[],[],[],[]
        joints = {j["id"]:j for j in spec["joints"]}
        for b in spec["bodies"]:
            if "driver" not in b:
                continue
            dr = b["driver"]
            master = joints[dr["joint"]]
            unit = scale(master["kind"])
            ratio = np.asarray(dr["axis"])*dr["ratio"]*scale(dr["kind"])/unit
            body = model.body(b["id"]).id
            for k in range(model.body_geomadr[body],model.body_geomadr[body]+model.body_geomnum[body]):
                if model.geom_group[k]!=2 or model.geom_contype[k] or model.geom_conaffinity[k]:
                    continue
                ids.append(k)
                addresses.append(model.jnt_qposadr[model.joint(dr["joint"]).id])
                starts.append(unit*master["start"])
                turns.append(ratio if dr["kind"]=="hinge" else np.zeros(3))
                slides.append(ratio if dr["kind"]=="slide" else np.zeros(3))
        self.ids,self.adr = np.array(ids,dtype=int),np.array(addresses,dtype=int)
        self.start,self.turn,self.slide = np.array(starts),np.asarray(turns),np.asarray(slides)
        self.p = model.geom_pos[self.ids].copy()
        self.r = rotation(model.geom_quat[self.ids]) if len(ids) else None
        model.geom_sameframe[self.ids] = 0
        self.previous = None

    def update(self,data):
        import mujoco as mj
        q = data.qpos[self.adr]
        if not q.size or np.array_equal(q,self.previous):
            return
        delta = (q-self.start)[:,None]
        rot = Rot.from_rotvec(delta*self.turn)
        self.m.geom_pos[self.ids] = rot.apply(self.p)+self.slide*delta
        self.m.geom_quat[self.ids] = quat(rot*self.r)
        mj.mj_kinematics(self.m,data)
        self.previous = q
