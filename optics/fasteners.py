"""CF125 clamp and hex socket heads for hold-downs, post locks and KM100s.

Dimensions in mm from the CF125 and PH2E drawings (mounts.SOURCES).
Metric thumb: https://www.thorlabs.com/item/TS6H/M
The actual compliance of its spring-loaded tip is approximated by post drag.
"""
from functools import lru_cache
from math import cos, sin, tan, pi, sqrt, radians
from bench import O


class Surface:
    """Ruled patches. Split vertices at machined edges for flat cap normals."""
    def __init__(self):
        self.vertices = []
        self.faces = []

    def band(self, a, b, *, outside=True, loop=False):
        n = len(a)
        assert len(b) == n
        base = len(self.vertices)
        self.vertices.extend(a)
        self.vertices.extend(b)
        for i in range(n if loop else n-1):
            j = (i+1) % n
            for tri in [(i,j,n+j), (i,n+j,n+i)]:
                if any(self.vertices[base+k]==self.vertices[base+l] for k,l in zip(tri,tri[1:]+tri[:1])):
                    continue
                self.faces.append([base+k for k in (tri if outside else tri[::-1])])

    def geometry(self):
        return ["mesh", [[round(v,5) for v in p] for p in self.vertices], self.faces]


def polar(r, a, z):
    return (r*cos(a),r*sin(a),z)


@lru_cache(None)
def head(radius,height,shoulder,flat,depth):
    """Circular OD with a chamfer, real internal hex flats and sloped lead-in."""
    out=Surface()
    angles=[i*pi/24 for i in range(48)]
    def circle(r,z):
        return [polar(r,a,z) for a in angles]
    def hexagon(flat,z):
        return [polar(flat/cos((a+pi/6)%(pi/3)-pi/6),a,z) for a in angles]

    # End face is the local XY plane, +X normal to the first flat.
    rings=[circle(radius-.20,-height),circle(radius,-height+.20),
           circle(radius,-shoulder),circle(radius-shoulder,0)]
    # The small KM100 socket is set back inside a round, countersunk knob.
    if flat<2:
        rings.extend((circle(2.43,0),circle(1.82,-.42),hexagon(flat+.17,-.42),
                      hexagon(flat,-.58),hexagon(flat,-depth)))
    else:
        rings.extend((hexagon(flat+.30,0),hexagon(flat,-.3),hexagon(flat,-depth)))
    for i,(a,b) in enumerate(zip(rings,rings[1:])):
        if i>=len(rings)-3:
            for side in range(6):
                idx=[(8*side-4+j)%48 for j in range(9)]
                out.band([a[j] for j in idx],[b[j] for j in idx])
        else:
            out.band(a,b,loop=True)
    return out.geometry()


@lru_cache(None)
def thread(turns,pitch=1.,radius=3.):
    """Truncated right-handed V crest on a metric or fine-pitch adjuster."""
    out=Surface()
    layers=[]
    for dz,dr in [(-.38,-.47),(-.066,-.016),(.066,-.016),(.38,-.47)]:
        layers.append([polar(radius+pitch*dr,i*pi/10,pitch*(dz+i/20)) for i in range(20*turns+1)])
    for a,b in zip(layers,layers[1:]):
        out.band(a,b)
    return out.geometry()


def wrench_head(body,R,H,mat,*,size=5,pitch=1.,shoulder=.30):
    """Head origin at the mouth; local +Z outwards. Clear each hex flat
    by 0.6% of the bit width so a seated key can take up the backlash."""
    depth,seat=(2.35,1.9) if size==2 else (3.12,2.65)
    body.joints[0]['socket']=dict(body=body.id,hex=size,depth=seat,pitch=pitch)
    # Six walls and a floor allow physical torque transfer. A single MuJoCo
    # mesh collision hull would instead seal off the entire socket.
    flat=.506*size
    outer=R*cos(pi/6)
    for i in range(6):
        body.contact('box',polar((flat+outer)*.5,i*pi/3,-depth*.5),
                     (outer-flat,R,depth),(0,0,i*60))
    bottom=(0,0,-(H+depth)*.5)
    body.contact('cyl',bottom,(R,H-depth))
    body.part(head(R,H,shoulder,flat,depth),O,O,mat)
    body.cyl(bottom,R-.20,H-depth,'#12151a',n=48)


def drive(base,key,point,rot=O,*,thumb=False):
    """Hinge and pitch-coupled prismatic joint, with a captive travel stop."""
    turns=2 if thumb else 6
    slide=base.child(key+'Lead',point,rot)
    slide.joint(key+'_lead',(0,0,1),None,None,kind='slide',mass=.001,follow=(key,1/360))
    name='thumb' if thumb else key+'Bolt'
    body=slide.child(name)
    title="Post lock" if thumb else ("Fork bolt" if key=='clamp' else "Base bolt "+key[-1])
    body.joint(key,(0,0,1),0,turns*360,step=1,mass=.008,title=title)
    R,H=(7.04,7.9) if thumb else (5.,6.)
    wrench_head(body,R,H,'anodized' if thumb else 'black',shoulder=.46 if thumb else .30)
    # Shank threads disappear into the tapped holder/table. Only the exposed
    # length needs visible crests. The mating thread is a joint constraint.
    length=9.1 if thumb else 16
    body.cyl((0,0,-H-length*.5),2.55,length,'steel',n=24)
    visible=6 if thumb else 10
    body.part(thread(visible),(0,0,-H-visible+.1),O,'steel')
    if thumb:
        body.label("THORLABS",(0,4.51,.018),8.4,1.38)
        body.label("5 mm",(0,-4.69,.018),4.8,1.14)
    else:
        body.label("12.9",(0,3.77,.018),2.65,.82,color="#9199a4")
    body.cyl((.78*R,0,.012),.37,.024,'silver',n=12)
    return body


@lru_cache(None)
def cf125():
    """CF125 stepped jaw, long counterbore, relieved underside and edge break.

    Separate ruled patches sample the same boundary curves. In particular,
    vertical walls and caps do not share vertex normals, and there are no
    internal side faces down the centerline of the metal.
    """
    out=Surface()
    def quarter(x,r,angle):
        return [(round(x+r*cos(t),6),round(r*sin(t),6))
                for t in [angle-i*pi/24 for i in range(13)]]

    def slot(r):
        return quarter(27.55,r,pi)+quarter(59.05,r,pi/2)

    def outer(bevel):
        return [(-3.8+bevel,17.28-bevel),(-2.93+bevel,18.15-bevel)] + [
            (x,y-bevel) for x,y in [(0,18.15),(3,17.96),(6,17.40),
                                   (23,13.70),(29,12.50),(34,11.80),
                                   (39,11.30),(45,11.04),(51,11.10),(56,11.48)]
        ] + quarter(58.2,11.8-bevel,pi/2)

    def jaw(upper,bevel):
        r=(13.05 if upper else 16.25)+bevel
        path=[(-3.8+bevel,r+.64),(-3.16+bevel,r)]
        for i in range(19):
            a=i*pi/36
            # The upper jaw ends in two short fingers bearing against the
            # pedestal shoulder. Below them the larger flange is unobstructed.
            u=min(1,max(0,(i-6)/3))
            rad=r+(3.2*u*u*(3-2*u) if upper else 0)
            path.append((round(rad*sin(a),6),round(rad*cos(a),6)))
        return path

    def wall(a,za,b,zb,orient):
        for sign in (-1,1):
            pa=[(x,y*sign,za) for x,y in a]
            pb=[(x,y*sign,zb) for x,y in b]
            out.band(pa,pb,outside=orient*sign>0)

    # The footprint is open at the jaw and closed around the elongated slot.
    rim,bevel=outer(0),outer(.50)
    lower,upper,cap=jaw(False,0),jaw(True,0),jaw(True,.50)
    wall(rim,1,rim,11.7,-1)
    wall(rim,11.7,bevel,12.2,-1)
    wall(lower,1,lower,4.7,1)
    wall(lower,4.7,upper,4.7,1)
    wall(upper,4.7,upper,11.7,1)
    wall(upper,11.7,cap,12.2,1)
    # Square cut ends of the two jaws.
    for a,z1,b,z2 in [(lower,1,lower,4.7),(upper,4.7,upper,11.7),(upper,11.7,cap,12.2)]:
        wall([rim[0],a[0]],z1,[(bevel if b==cap else rim)[0],b[0]],z2,1)
    profile=[(5.5,1),(5.5,1.94),(3.32,1.94),(3.32,4.7),
             (6.94,4.7),(6.94,11.7),(7.44,12.2)]
    for (a,z1),(b,z2) in zip(profile,profile[1:]):
        wall(slot(a),z1,slot(b),z2,1)

    def plane(a,b,z,sign):
        # Triangulate between two X-monotone chains. Extra vertices along
        # straight edges keep the slot and jaw contours exactly on the caps.
        xs=sorted(set(x for x,y in a+b))
        def sample(curve):
            j=0
            for x in xs:
                while x>curve[j+1][0]:j+=1
                u,y=curve[j]
                v,t=curve[j+1]
                yield x,y+(t-y)*(x-u)/(v-u)
        wall(list(sample(a)),z,list(sample(b)),z,sign)

    plane(lower+slot(5.5)+[rim[-1]],rim,1,-1)
    plane(cap+slot(7.44)+[bevel[-1]],bevel,12.2,1)
    return out.geometry()


def hold_down(b,d,*,tap=None):
    b.part(cf125(),O,O,'brushed')
    # Heel touches the table; the stepped jaw bears on the 4.7 mm flange.
    b.box((67.3,0,.55),(2.8,9.8,1.1),'brushed',bevel=.35)
    for s in (-1,1):
        b.contact('box',(40,s*9,6.55),(43,4,11))
        b.contact('box',(6.5,s*15.5,6.55),(19,4.4,11),(0,0,-s*10))
    b.contact('box',(18.2,0,6.55),(3.5,22,11))
    b.contact('box',(67.9,0,6.55),(3.2,8,11))
    bolt,x=(b,d) if tap is None else (tap,0)
    bolt.ring((x,0,5.4),6.55,3.12,1.4,'silver',n=48)
    drive(bolt,"clamp",(x,0,12.1))
    # Engraving follows the radius at the toe as on the actual stainless fork.
    text="THORLABS CF125"
    for i,ch in enumerate(text):
        if ch==' ':continue
        a=(i-(len(text)-1)*.5)*8.7
        b.label(ch,(58.2+9.75*cos(radians(a)),9.75*sin(radians(a)),12.22),
                1.36,2.32,(0,0,a+90),color="#515356")
