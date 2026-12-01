"""Reflected-light cameras of the probe station and stereo bonder."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from pads_layout import pattern


def describe(sim,channel='camera'):
    if channel not in ('camera','eyepiece'):raise ValueError(channel)
    probe=sim.asset=='probe'
    axis=sim.site('inspection_axis' if probe else 'inspection_optical_axis')
    if probe:
        mag=5.
        plane=.17075+sim.q('optic_focus_travel')
        center=(sim.site('left_pad')+sim.site('right_pad'))*.5
        camera=min(1.,max(0.,sim.q('light_path_travel')/.012))
    else:
        frac=min(1.,max(0.,sim.q('zoom_angle')/1.20))
        mag=.8+3.2*frac
        # Non-parfocal relay: zooming in raises the plane of best focus.
        plane=.09275+sim.q('scope_focus_travel')+.0015*frac**1.45
        center=sim.site('chip_surface')
        camera=.5
    field=.013/mag
    light=camera if channel=='camera' else 1.-camera
    if light<.001:light=0.
    err=math.dist(center[:2],axis[:2])
    dz=float(center[2]-plane)
    if not light:reason=channel+'_port_dark'
    elif abs(center[2]-sim.site('landing')[2]-.001)>.0003:reason='chip_off_stage'
    elif err>field/2:reason='pads_out_of_view'
    elif abs(dz)>(.00004 if probe else .00010):reason='out_of_focus'
    else:reason='image_available'
    return dict(channel=channel,time_s=float(sim.d.time),center_error_m=err,
                optical_status=reason,magnification=round(mag,2),field_width_m=field,
                axis_xy_m=axis[:2].tolist(),defocus_m=dz,focus_m=plane,
                camera_fraction=camera,eyepiece_fraction=1-camera,illumination_fraction=1.,
                throughput=light,accepted=reason=='image_available',
                reasons=[] if reason=='image_available' else [reason])


def capture(sim,channel='camera',size=256):
    state=describe(sim,channel)
    return {**state,**_image(sim,state,size)}


_LETTERS=[
 [[(-.35,-.5),(0,.5),(.35,-.5)],[(-.23,-.16),(.23,-.16)]],
 [[(-.32,-.5),(-.32,.5),(.16,.5),(.31,.38),(.31,.13),(.12,0),(-.32,0)],
  [(.12,0),(.33,-.13),(.33,-.38),(.19,-.5),(-.32,-.5)]],
 [[(.33,.33),(.16,.5),(-.17,.5),(-.33,.3),(-.33,-.29),(-.16,-.5),(.19,-.5),(.33,-.32)]],
 [[(-.32,-.5),(-.32,.5),(.04,.5),(.32,.33),(.32,-.32),(.04,-.5),(-.32,-.5)]]
]


def _image(s,v,size):
    if not 64<=size<=1024:raise ValueError('Unsupported image size')
    if not v['throughput']:return dict(rgb=np.zeros((size,size,3),np.uint8),sharpness=0.)
    probe=s.asset=='probe'
    n=min(2*size,1152)
    pp=n/v['field_width_m']
    cx,cy=v['axis_xy_m']
    chip=s.d.site('chip_surface')
    rot=chip.xmat.reshape(3,3)
    def point(xyz):return n/2+(xyz[0]-cx)*pp,n/2-(xyz[1]-cy)*pp
    def pt(x,y):return point(chip.xpos+rot[:,0]*(x*.001)+rot[:,1]*(y*.001))
    def pixels(mm):return max(1,round(mm*.001*pp))
    def blur(error):
        na=.14 if probe else .03+.025*v['magnification']
        return min(.2*n,math.hypot(.23*550e-9/na,.50*na*error)*pp)
    im=Image.new('RGB',(n,n),(2,3,4) if probe else (68,72,76))
    if v['center_error_m']<.016 and chip.xpos[2]>s.site('landing')[2]-.001:
        d=ImageDraw.Draw(im)
        def square(x,y,w,fill):
            d.polygon([pt(x+i*w,y+j*w) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))],fill)
        square(0,0,5,(32,25,58))
        if rot[2,2]>0:
            if probe:d.line([pt(.25,-.35),pt(.95,-.35)],(17,14,24),pixels(.032))
            for i,(x,y) in enumerate(pattern(s.asset)):
                square(x,y,.100,(136,91,28))
                square(x,y,.096,(232,177,60))
                for line in _LETTERS[i]:
                    d.line([pt(x+j*.087,y-.195+k*.087) for j,k in line],
                           (227,175,60),pixels(.011))
            # Top projection of the wire as it pays out, or moves with the chip.
            anchors=s.extra.get('wire_anchors_m',())
            if anchors and not s.extra.get('wire_broken'):
                ends=[pt(x*1e3,y*1e3) for x,y,z in anchors]
                if len(ends)==1:ends.append(point(s.site('bond_tip')))
                d.line(ends,(127,76,10),pixels(.025))
                d.line(ends,(255,214,99),pixels(.010))
        im=im.filter(ImageFilter.GaussianBlur(blur(v['defocus_m'])))
    # Project each moving tool tip separately. At touchdown its sharp
    # silhouette lies on the pad; well above the work plane it defocuses.
    for name in (('left','right') if probe else ('bond',)):
        p=s.site(name+'_tip')
        if abs(p[2]-v['focus_m'])>.008:continue
        x,y=point(p)
        tip_width=.025 if probe else .036
        w=tip_width*.001*pp
        length=pp*.005
        if probe:
            a,b=point(s.site(name+'_shank_start'));dx,dy=a-x,b-y
            norm=math.hypot(dx,dy);dx/=norm;dy/=norm
        else:
            # Oblique front pupil sees the wedge recede toward the rear.
            dx=0.;dy=-1.
        def ray(t,k):
            half=w+t*(.036 if probe else .205)
            return x+dx*t-dy*half*k,y+dy*t+dx*half*k
        layer=Image.new('RGBA',(n,n))
        d=ImageDraw.Draw(layer)
        for low,high,c in ((-1,1,(16,18,20)),(-.84,.35,(62,68,73)),
                           (-.49,-.06,(170,185,200)),(-.44,-.30,(225,237,240))):
            d.polygon([ray(t,k) for k,t in ((low,0),(low,length),(high,length),(high,0))],c+(255,))
        if probe:d.ellipse((x-w,y-w,x+w,y+w),fill=(79,84,92,255))
        layer=layer.filter(ImageFilter.GaussianBlur(blur(float(p[2]-v['focus_m']))))
        im.paste(layer,(0,0),layer.getchannel('A'))
    linear=np.asarray(im.resize((size,size),Image.Resampling.LANCZOS),np.float32)/255
    sensor=(np.arange(size,dtype=np.float32)+.5)/size-.5
    vignette=1.-.35*(sensor[:,None]**2+sensor[None,:]**2)
    linear*=((1 if probe else 1.65)*v['throughput']*vignette)[:,:,None]
    rng=np.random.default_rng(319+round(v['time_s']*1000))
    linear+=rng.standard_normal(linear.shape,dtype=np.float32)*np.sqrt(1e-7+linear/14000)
    gray=linear.mean(axis=2)
    sharpness=float(np.mean((gray[2:]-gray[:-2])**2)+np.mean((gray[:,2:]-gray[:,:-2])**2))
    rgb=(255*np.clip(linear+.0008,0.,1.)**(1/2.2)).astype('uint8')
    return dict(rgb=rgb,sharpness=sharpness)
