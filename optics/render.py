"""Export an editable Blender workbench and render the aligned MuJoCo pose.

    blender -b -P optics/render.py -- atto-free --blend /tmp/atto-free.blend

No external Python packages. Set CYCLES_BACKEND=OPTIX to render on a GPU.
"""
import argparse
import gzip
import json
import math
import os
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

HERE = Path(__file__).resolve().parent
FINISH = json.loads((HERE/"materials.json").read_text())
VIEWS = ("overview", "detail", "cutaway", "tools")
KIT = ("drawer", "iris")


def meters(p):
    return Vector(p) * .001


def transform(p, q):
    return Matrix.Translation(meters(p)) @ Quaternion(q).to_matrix().to_4x4()


def color(label):
    a = [int(label[i:i+2],16)/255 for i in (1,3,5)]
    return tuple(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in a)+(1.,)


def material(name):
    if bpy.data.materials.get(name):
        return bpy.data.materials[name]
    if name.startswith("filter"):
        rgb = ("#a6d7df","#ebac44","#cd492f","#379dbf","#4aae91","#af5480")[int(name[6:])]
        metal,rough=.32,.07
    elif name.startswith("nd"):
        rgb,metal,rough = FINISH["ndgradient"]
    else:
        rgb,metal,rough,*_ = FINISH.get(name,(name,.28,.36))
    m = bpy.data.materials.new(name)
    m.diffuse_color = color(rgb)
    m.metallic, m.roughness = metal, rough
    m.use_nodes = True
    tree = m.node_tree
    nodes, link = tree.nodes, tree.links.new
    bs = nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = color(rgb)
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Roughness'].default_value = rough
    if name.startswith("filter"):
        bs.inputs["Transmission Weight"].default_value=.72
        return m
    if name=="waveglass":
        bs.inputs['Transmission Weight'].default_value=1
        bs.inputs['IOR'].default_value=1.46
        m.diffuse_color=(*color(rgb)[:3],FINISH[name][3])
        return m
    if name.endswith('glass'):
        base,a = {"glass":("#e0f5ff",.98), "blueglass":("#7699c7",.77),
                  "darkglass":("#383549",.42)}[name]
        bs.inputs['Transmission Weight'].default_value = a
        bs.inputs['Base Color'].default_value = color(base)
        bs.inputs['Metallic'].default_value = .01 if name=='glass' else .21
        bs.inputs['Roughness'].default_value = .032
        return m
    if name=="mirror":
        return m
    def op(action,x,y=None):
        node=nodes.new("ShaderNodeMath")
        node.operation=action
        for i,value in enumerate((x,y)):
            if value is None:
                break
            if isinstance(value,(int,float)):
                node.inputs[i].default_value=value
            else:
                link(value,node.inputs[i])
        return node.outputs[0]
    def split(value):
        s=nodes.new('ShaderNodeSeparateXYZ')
        link(value,s.inputs[0])
        return s.outputs
    if name.startswith("nd"):
        if name=="ndgradient":
            xy=split(nodes.new("ShaderNodeTexCoord").outputs["Object"])
            angle=op("ARCTAN2",op("MULTIPLY",xy[1],-1),xy[0])
            turn=op("FRACT",op("DIVIDE",angle,2*math.pi))
            od=op("MULTIPLY",op("LESS_THAN",turn,.75),op("ADD",.04,op("MULTIPLY",turn,3.96/.75)))
        else:
            od=float(name[2:])
        # Rays traverse both faces of the substrate. A rotating, angularly
        # varying coat on the actual solid avoids radial wedge seams.
        trans=op("POWER",10,op("MULTIPLY",od,-.5))
        mix=nodes.new("ShaderNodeMixShader")
        link(trans,mix.inputs[0]);link(bs.outputs[0],mix.inputs[1])
        glass=nodes.new("ShaderNodeBsdfGlass")
        glass.inputs['IOR'].default_value=1.46
        link(glass.outputs[0],mix.inputs[2])
        link(mix.outputs[0],nodes['Material Output'].inputs[0])
        return m
    coords = nodes.new("ShaderNodeNewGeometry")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs['Scale'].default_value = 5200
    noise.inputs['Detail'].default_value = 2.
    link(coords.outputs["Position"],noise.inputs[0])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value=.000006 if metal<.7 else .000003
    bump.inputs["Strength"].default_value=.34
    link(noise.outputs[0],bump.inputs["Height"])
    link(bump.outputs[0],bs.inputs["Normal"])
    link(op("ADD",rough-.085,op("MULTIPLY",noise.outputs[0],.17)),bs.inputs["Roughness"])
    if name=="brushed":
        tex=nodes.new("ShaderNodeTexCoord");stretch=nodes.new("ShaderNodeVectorMath")
        stretch.operation="MULTIPLY"
        stretch.inputs[1].default_value=(.048,2.69,2.69)
        link(tex.outputs["Object"],stretch.inputs[0])
        link(stretch.outputs["Vector"],noise.inputs[0])
        bs.inputs['Anisotropic'].default_value=.46
    elif name in ("aluminum","steel","silver","holes"):
        bs.inputs['Anisotropic'].default_value=.26
    if name in ("holes","blackholes"):
        # A single metric tap grid across every piece of the board.
        xy=split(coords.outputs["Position"])
        up=op("GREATER_THAN",split(coords.outputs["Normal"])[2],.999)
        offsets=[op("PINGPONG",xy[i],.0125) for i in (0,1)]
        r=op("SQRT",op("ADD",*(op("MULTIPLY",v,v) for v in offsets)))
        def smooth(a,b):
            n=nodes.new("ShaderNodeMapRange")
            n.interpolation_type="SMOOTHSTEP"
            link(r,n.inputs[0]);n.inputs[1].default_value=a;n.inputs[2].default_value=b
            return op("MULTIPLY",up,op("SUBTRACT",1,n.outputs[0]))
        dark=smooth(.00264,.00302)
        alloy=nodes.new("ShaderNodeMixRGB")
        link(dark,alloy.inputs[0]);alloy.inputs[1].default_value=color(rgb)
        alloy.inputs[2].default_value=(.008,.0085,.009,1)
        link(alloy.outputs[0],bs.inputs["Base Color"])
        recess=nodes.new("ShaderNodeBump")
        recess.inputs["Distance"].default_value=.00125
        link(bump.outputs[0],recess.inputs["Normal"])
        link(op("MULTIPLY",-1,smooth(.00245,.00374)),recess.inputs["Height"])
        link(recess.outputs[0],bs.inputs["Normal"])
    return m


def block(data,w,d,h,b):
    bm=bmesh.new()
    bmesh.ops.create_cube(bm,size=1)
    bmesh.ops.scale(bm,vec=(w,d,h),verts=bm.verts)
    b=min(max(b,.17),.485*min(w,d,h))
    if b>.04:
        bmesh.ops.bevel(bm,geom=list(bm.edges),offset=b,segments=5 if b>3 else 3,
                        affect="EDGES",profile=.5)
    bmesh.ops.scale(bm,vec=(.001,)*3,verts=bm.verts)
    bm.normal_update()
    # Interpolate chamfers without rounding broad housing faces.
    for face in bm.faces:
        face.smooth=max(abs(v) for v in face.normal)<.99997
    bm.to_mesh(data);bm.free()


def revolve(data,n,profile,solid):
    n=max(32,n) if n>=12 else n
    verts=[meters((r*math.cos(i*2*math.pi/n),r*math.sin(i*2*math.pi/n),z))
           for r,z in profile for i in range(n)]
    faces=[]; smooth=[]
    for j in range(len(profile)-int(solid)):
        m=(j+1)%len(profile)
        for i in range(n):
            k=(i+1)%n
            faces.append((j*n+i,j*n+k,m*n+k,m*n+i))
            smooth.append(n>=12 and profile[j][1]!=profile[m][1])
    if solid:
        faces.extend((tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))))
    data.from_pydata(verts,[],faces)
    for p,v in zip(data.polygons,smooth):
        p.use_smooth=v
    data.set_sharp_from_angle(angle=.60)


def shape(idx,s,mat):
    kind,*a=s
    tag=f"{kind} · {idx} · {mat}"
    if kind=='cable':
        points,r,n=a
        data=bpy.data.curves.new(tag,"CURVE")
        data.dimensions="3D";data.bevel_depth=.001*r
        data.resolution_u=8;data.bevel_resolution=3;data.use_fill_caps=True
        poly=data.splines.new("BEZIER");poly.bezier_points.add(len(points)-1)
        for i,pt in enumerate(poly.bezier_points):
            p=meters(points[i]);pre=p-meters(points[max(0,i-1)])
            post=meters(points[min(len(points)-1,i+1)])-p
            tangent=(post.normalized()+pre.normalized()).normalized()
            # Bound each handle's height so slack can't clip the bench skin.
            def trim(v,neighbor):
                v[2]=max(min(p.z,neighbor.z),min(v[2],max(p.z,neighbor.z)))
                return v
            pt.co=p
            pt.handle_left=trim(p-pre.length*tangent/3,p-pre)
            pt.handle_right=trim(p+post.length*tangent/3,p+post)
    elif kind=='label':
        data=bpy.data.curves.new(a[0],"FONT")
        data.body=a[0];data.align_x="CENTER";data.align_y="CENTER"
        data.size=.001;data.resolution_u=3
        mat=a[3]
    else:
        data=bpy.data.meshes.new(tag)
        if kind=="box":
            block(data,*a)
        elif kind=="mesh":
            data.from_pydata([meters(v) for v in a[0]],[],a[1])
            data.shade_smooth();data.set_sharp_from_angle(angle=.54)
        elif kind=="cyl":
            r,h,R,n=a
            b=min(.16,r*.09,R*.09,h*.10)
            profile=[(r-b,-h/2),(r,b-h/2),(R,h/2-b),(R-b,h/2)]
            revolve(data,n,profile,True)
        elif kind=="ring":
            r,u,h,n=a
            b=min(.16,(r-u)*.2,h*.17)
            profile=[(r-b,-h/2),(r,b-h/2),(r,h/2-b),(r-b,h/2),
                     (u+b,h/2),(u,h/2-b),(u,b-h/2),(u+b,-h/2)]
            revolve(data,n,profile,False)
        else:
            raise ValueError(kind)
    data.materials.append(material(mat))
    return data


def group(parent,name):
    c=bpy.data.collections.new(name)
    parent.children.link(c)
    return c


def add(col,name,data,matrix=Matrix.Identity(4),parent=None):
    obj=bpy.data.objects.new(name,data)
    col.objects.link(obj)
    if parent is not None:
        obj.parent=parent
    obj.matrix_basis=matrix
    if data is None:
        obj.empty_display_size=.01
    return obj


def model(spec):
    """Keep apparatus, cover groups and MuJoCo body transforms separable."""
    top=bpy.context.scene.collection
    ids={c["id"]:group(top,c["id"]+" | "+c["title"]) for c in spec["components"]}
    cache={};placed={};world={};covers={};labels=[]
    kinds={c["id"]:c["kind"] for c in spec["components"]}
    start=spec["start"]
    for body in spec["bodies"]:
        key,comp,prev=body['id'],body['comp'],body['parent']
        col=ids[comp] if not prev else placed[prev].users_collection[0]
        if key==comp+".cover":
            col=group(col,"Cover | "+comp)
            covers[comp]=col
        pose=start['poses'][key]
        world[key]=transform(pose["p"],pose["q"])
        m=world[key] if not prev else world[prev].inverted() @ world[key]
        if (d:=body.get("driver")):
            q=start['q'][d["joint"]]*d["ratio"]
            offset=Matrix.Rotation(math.radians(q),4,d["axis"]) if d["kind"]=="hinge" else Matrix.Translation(meters(d["axis"])*q)
            m=m @ offset
        placed[key]=ob=add(col,key,None,m,placed.get(prev))
        for idx,p,q,mat in body["draw"]:
            if mat=="filter0":
                continue  # clear station
            if mat.startswith("filter") and kinds[comp]=="nd_wheel":
                mat="nd"+str((0,.3,.6,1,2,3)[int(mat[6:])])
            s=spec["shapes"][idx]
            if (idx,mat) not in cache:
                cache[idx,mat]=shape(idx,s,mat)
            child=add(col,key+" | "+(s[1] if s[0]=="label" else mat),cache[idx,mat],transform(p,q),ob)
            if s[0]=="label":
                w,h=s[2:4]
                if s[5]:
                    bg=shape(idx,["box",w,h,.016,0],s[5])
                    add(col,key+" | printed plate",bg,transform(p,q),ob)
                child.location+=Quaternion(q) @ Vector((0,0,.000025))
                labels.append((child,w,h))
    bpy.context.view_layer.update()
    for text,w,h in labels:
        x,y,z=text.dimensions
        if x*y>0:
            text.scale=(min(.00093*w/x,.00086*h/y),)*3
    if "hood" in ids:
        covers["hood"]=ids["hood"]
    return covers


def studio(scene):
    col=group(scene.collection,"Studio | cameras and illumination")
    scene.render.engine="CYCLES"
    scene.view_settings.view_transform="AgX"
    scene.view_settings.look="AgX - Medium High Contrast"
    scene.view_settings.exposure=-.15
    scene.world=bpy.data.worlds.new("Reflected studio")
    scene.world.use_nodes=True
    tree=scene.world.node_tree
    env=tree.nodes.new("ShaderNodeTexEnvironment")
    hdr=HERE.parent/'assets/lighting/studio_small_09_1k.hdr'
    if hdr.is_file():
        env.image=bpy.data.images.load(str(hdr))
        env.image.pack()
        tex=tree.nodes.new('ShaderNodeTexCoord')
        mapping=tree.nodes.new('ShaderNodeMapping')
        mapping.inputs['Rotation'].default_value[2]=math.radians(120)
        tree.links.new(tex.outputs['Generated'],mapping.inputs[0])
        tree.links.new(mapping.outputs[0],env.inputs[0])
        tree.links.new(env.outputs[0],tree.nodes['Background'].inputs[0])
    tree.nodes['Background'].inputs[1].default_value=.42
    for name,xyz,energy,sx,sy,rgb in (
            ("Window strip",(-.71,-1.25,3.),260,.55,3.42,(1,.965,.92)),
            ("Reflector",(5.6,.05,2.83),185,2.12,2.86,(.9,.947,1.)),
            ("Rear highlight",(1.84,4.04,2.4),236,4.22,.41,(1,1,1)),
            ("Key",(1.73,-.63,3.27),180,2.4,.58,(1,.984,.953))):
        light=bpy.data.lights.new(name,"AREA")
        light.energy=energy;light.shape="RECTANGLE"
        light.size=sx;light.size_y=sy;light.color=rgb
        obj=add(col,name,light)
        obj.location=xyz
        obj.rotation_euler=(Vector((2,1,0))-Vector(xyz)).to_track_quat("-Z","Y").to_euler()
    floor=shape("ground",["box",90000,90000,12,.2],"#939598")
    floor.materials[0].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value=.03
    add(col,"Studio floor",floor).location=(0,0,-.906)
    return col


def cameras(col,spec):
    def shot(key,center,direction,width,lens=67,hide=()):
        obj=add(col,key,bpy.data.cameras.new(key))
        obj.data.lens=lens
        obj.data.clip_start=.0004
        obj.data.sensor_width=36
        obj.data.display_size=.045
        delta=Vector(direction).normalized()*width*lens/36
        obj.location=Vector(center)+delta
        obj.rotation_euler=(-delta).to_track_quat("-Z","Y").to_euler()
        return obj,hide
    if spec["id"]=="montana":
        tools,hide=shot("04 | Cards and hex tools",(.640,.314,.041),(.065,-.785,1),.246,82)
        # Frame both trays vertically, including when the camera is selected
        # in Blender at the landscape aspect ratio of the other views.
        tools.data.sensor_fit="VERTICAL"
        tools.data.sensor_height=36
        tools.data.dof.use_dof=True
        tools.data.dof.focus_distance=.246*82/36
        tools.data.dof.aperture_fstop=168
        iris=shot("06 | Assembled iris",(.804,.300,.077),(-.12,1,.43),.193,62)
        iris[0].data.dof.use_dof=True
        iris[0].data.dof.focus_distance=.193*62/36-.010
        iris[0].data.dof.aperture_fstop=45
        return {
            "overview": shot("01 | Table",(1.5,1.09,-.30),(.5,-1,.87),4.7,75),
            "detail": shot("02 | Cold window",(.995,.655,.217),(.27,-1,.44),1.38,68),
            "cutaway": shot("03 | Cryostat", (1.108,.557,.124),(-.31,-1,.48),.14,62,("cryo","hood")),
            "tools": (tools,hide),
            "drawer": shot("05 | Parts drawer",(.790,-.118,-.328),(.015,-.154,1),.342,79),
            "iris": iris,
        }
    sample=Vector(spec["start"]["sites"]["cryo.sample"]["p"])*.001
    if spec['id']=="atto-fiber":
        light=bpy.data.lights.new("Probe | reflected light","AREA")
        light.energy=.16
        light.shape="RECTANGLE";light.size=.095;light.size_y=.17
        lamp=add(col,light.name,light)
        lamp.location=sample+Vector((-.09,-.11,.16))
        lamp.rotation_euler=(sample-lamp.location).to_track_quat("-Z","Y").to_euler()
        cut=shot("03 | Vertical probe",tuple(sample+Vector((0,0,.005))),
                 (.28,-1,.31),.167,68,("cryo","hood"))
    else:
        cut=shot("03 | Detector ports",(2.331,1.644,.23),(-.12,-.51,2.47),
                 .956,78,("spec","hood"))
        light=bpy.data.lights.new("Grating | ceiling bounce","AREA")
        light.energy=1.65
        light.shape="RECTANGLE";light.size=.19;light.size_y=.24
        lamp=add(col,light.name,light)
        lamp.location=(2.36,1.72,.47)
        lamp.rotation_euler=(Vector((2.37,1.59,.175))-lamp.location).to_track_quat("-Z","Y").to_euler()
    return {
        "overview": shot("01 | Workcell",(2.18,.95,-.19),(.42,-1,.78),5.38,76),
        "detail": shot("02 | Raised board",(3.984,.453,.522),(-.37,-1,.76),1.27,63,("hood",)),
        "cutaway": cut,
    }


def configure(scene,samples):
    scene.cycles.samples=samples
    scene.cycles.max_bounces=12
    scene.cycles.transmission_bounces=8
    scene.cycles.transparent_max_bounces=10
    scene.cycles.sample_clamp_indirect=6
    scene.cycles.adaptive_threshold=.008
    scene.cycles.use_denoising=True
    scene.cycles.denoising_prefilter="ACCURATE"
    backend=os.getenv("CYCLES_BACKEND","CPU").upper()
    if backend!="CPU":
        prefs=bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type=backend
        prefs.refresh_devices()
        for d in prefs.devices:
            d.use=d.type==backend
        if not any(d.use for d in prefs.devices):
            raise RuntimeError("No "+backend+" device")
        scene.cycles.device="GPU"
        scene.cycles.denoising_use_gpu=True
    scene.render.image_settings.file_format="JPEG"
    scene.render.image_settings.quality=94


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("setup",choices=("montana","atto-free","atto-fiber"))
    ap.add_argument("--data",type=Path,default=HERE/"data")
    ap.add_argument("--out",type=Path,default=HERE/"data")
    ap.add_argument("--blend",type=Path)
    ap.add_argument("--samples",type=int,default=96)
    ap.add_argument("--width",type=int,default=2250)
    ap.add_argument("--views",nargs="*",choices=VIEWS+KIT)
    ap.add_argument("--pose",type=Path,help="JSON snapshot from Lab.observe()")
    args=ap.parse_args(sys.argv[sys.argv.index("--")+1:])
    if args.setup!="montana" and set(args.views or [])&{"tools",*KIT}:
        ap.error("The tools, parts drawer and iris views use the Montana arrangement.")
    spec=json.loads(gzip.decompress((args.data/(args.setup+".json.gz")).read_bytes()))
    if args.pose:spec['start']=json.loads(args.pose.read_text())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system="METRIC"
    scene.unit_settings.length_unit="MILLIMETERS"
    scene.render.resolution_x=args.width
    scene.render.resolution_y=round(args.width*2/3)
    scene.render.resolution_percentage=100
    covers=model(spec)
    lenses=cameras(studio(scene),spec)
    configure(scene,args.samples)
    args.out.mkdir(parents=True,exist_ok=True)
    def select(view):
        scene.camera,hide=lenses[view]
        scene.render.resolution_y=args.width if view in ("tools","iris") else round(args.width*2/3)
        for name in ("Grating | ceiling bounce","Probe | reflected light"):
            if (lamp:=bpy.data.objects.get(name)):
                lamp.hide_render=lamp.hide_viewport=view!="cutaway"
        for name,col in covers.items():
            col.hide_render=col.hide_viewport=name in hide
        stem="tools" if view=="tools" else args.setup+("-"+view if view!="overview" else "")
        scene.render.filepath=str((args.out/(stem+".jpg")).resolve())
    if args.blend:
        select("overview")
        for area in bpy.context.screen.areas:
            if area.type=="VIEW_3D":
                v=area.spaces.active
                v.overlay.show_overlays=False
                v.region_3d.view_perspective="CAMERA"
                v.shading.color_type="MATERIAL"
                v.clip_start=.0005
        args.blend.parent.mkdir(parents=True,exist_ok=True)
        scene.render.filepath="//"+args.setup+".jpg"
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()),compress=True)
    for v in [k for k in lenses if k in VIEWS] if args.views is None else args.views:
        select(v)
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    main()
