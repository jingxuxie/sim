"""Reflected-light registration of a free patterned chip and an etched slide.

The outline is on the underside of 1 mm glass. A first-order axial shift
accounts for viewing through glass. Working distances and NA are estimates.
Each layer has an independent blur radius; no overlay tracks the chip.
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from imaging import optical_path_state

CHIP_ANGLE=math.radians(32)
ARROW=((-180,-22),(65,-22),(65,-83),(180,0),(65,83),(65,22),(-180,22))
# slot, working distance from the physical tip, numerical aperture
LENSES={10:(0,.020,.16),20:(1,.032,.28),50:(2,.018,.42)}

def describe(s,channel='camera'):
    v=optical_path_state(s,channel)
    mag=None
    if v['objective_indexed']:
        mag=(10,20,50,None)[round(-s.q('objective_angle')/(math.pi/2))%4]
    slot,wd,na=LENSES.get(mag,LENSES[20])
    seat=s.site('objective_seat_'+str(slot))
    tip=s.site('objective_tip_'+str(slot))
    axis=tip+(tip-seat)*(wd/np.linalg.norm(tip-seat))
    chip=s.site('arrow_marker')
    glass=s.site('stamp_contact')
    rot=s.d.xmat[s.m.body('chip').id].reshape(3,3)
    phi=math.remainder(math.atan2(rot[1,0],rot[0,0])+CHIP_ANGLE,math.tau)
    # The arrow is 4.5 mm in from the short edge of the slide.
    through=(-.0045 < axis[0]-glass[0] < .0705 and abs(axis[1]-glass[1])<.0125)
    refraction=.001*(1-1/1.52) if through else 0.
    dz=[float(p[2]+refraction-axis[2]) for p in (glass,chip)]
    v.update(time_s=float(s.d.time),magnification=mag,field_width_m=.013/(mag or 20),na=na,
             axis_xy_m=axis[:2].tolist(),glass_xy_m=glass[:2].tolist(),chip_xy_m=chip[:2].tolist(),
             gap_m=float(glass[2]-chip[2]),glass_defocus_m=dz[0],chip_defocus_m=dz[1],
             error_m=math.dist(glass[:2],chip[:2]),angle_error_rad=phi,
             glass_center_error_m=math.dist(glass[:2],axis[:2]),
             focus_plane=('glass' if abs(dz[0])<7e-6 else 'chip' if abs(dz[1])<7e-6 else None),
             defocus_m=min(dz,key=abs))
    return v

def capture(sim,channel='camera',size=256):
    v=describe(sim,channel)
    v['sharpness']=0.
    if not v['throughput']:
        v['rgb']=np.zeros((size,size,3),np.uint8)
        return v
    pixel=v['field_width_m']/size
    x,y=v['axis_xy_m']
    u=((np.arange(size,dtype=np.float32)+.5)-size/2)*pixel
    X=x-u[None,:]
    Y=y+u[:,None]
    # Invert both stage directions; pixel rows increase downward.
    center=sim.site('chip_surface')
    a=v['angle_error_rad']-CHIP_ANGLE
    xx=(X-center[0])*math.cos(a)+(Y-center[1])*math.sin(a)
    yy=-(X-center[0])*math.sin(a)+(Y-center[1])*math.cos(a)
    loaded=center[2]>.1618
    wafer=(np.abs(xx)<.005)&(np.abs(yy)<.005)&loaded
    linear=np.zeros((size,size,3),np.float32)+[.31,.30,.275]
    linear[wafer]=[.115,.140,.213]
    # Low-contrast texture anchored to the silicon; faded by defocus.
    texture=np.sin(xx*7.16e4+np.cos(yy*4.41e4))*np.sin(yy*1.33e5)
    linear+=.006*texture[:,:,None]/(1+(v['chip_defocus_m']/.00006)**2)
    def glyph(xy,angle,dz,outline):
        c,s=math.cos(angle),math.sin(angle)
        sigma=math.hypot(.21*550e-9/v['na'],.5*abs(dz)*v['na'])/pixel
        if sigma>size or math.dist(xy,(x,y))>v['field_width_m']+.0002+sigma*pixel*3:
            return 0.
        pad=min(size,math.ceil(3*sigma)+2)
        scale=2
        n=scale*(size+2*pad)
        mask=Image.new('L',(n,n));draw=ImageDraw.Draw(mask)
        coords=[(n/2-(xy[0]-x+(u*c-w*s)*1e-6)*scale/pixel,
                 n/2+(xy[1]-y+(u*s+w*c)*1e-6)*scale/pixel) for u,w in ARROW]
        if outline:
            draw.line(coords+coords[:1],fill=255,width=max(1,round(5e-6*scale/pixel)),joint='curve')
        else:draw.polygon(coords,fill=255)
        mask=mask.filter(ImageFilter.GaussianBlur(sigma*scale))
        mask=mask.crop((pad*scale,pad*scale,n-pad*scale,n-pad*scale)).resize((size,size),Image.Resampling.BOX)
        return np.asarray(mask,dtype=np.float32)[:,:,None]/255.
    if loaded:
        f=glyph(v['chip_xy_m'],v['angle_error_rad'],v['chip_defocus_m'],False)
        linear=linear*(1-f)+np.array([.84,.57,.185])*f
    f=glyph(v['glass_xy_m'],0,v['glass_defocus_m'],True)
    linear*=1-.94*f
    illumination=v['throughput']*(1-.3*((X-x)**2+(Y-y)**2)/v['field_width_m']**2)
    linear*=illumination[:,:,None]
    rng=np.random.default_rng(698+round(v['time_s']*1000))
    linear+=rng.standard_normal(linear.shape,dtype=np.float32)*np.sqrt(1e-6+linear/23000.)
    gray=linear.mean(axis=2)
    v['sharpness']=float(np.mean((gray[2:] - gray[:-2])**2)+np.mean((gray[:,2:] - gray[:,:-2])**2))
    v['rgb']=np.uint8(np.rint(np.clip(linear,0,1)**(1/2.2)*255))
    return v
