"""Overlapping survey fields and pixel-only localization of the low-power star.

The approach uses the outline of the die, not the marker location or yaw.
Camera X/Y are inverted; raster rows count down.
"""
import numpy as np
from scipy import ndimage

# The first field contains pads for focusing. Continue along that row,
# then snake across the middle rows. Offsets are in the laboratory frame.
FIELDS=[(x*.001,y*.001) for x,y in (
    (-2.7,-2.7),(-.9,-2.7),(.9,-2.7),(.9,-.9),(-.9,-.9),
    (-.9,.9),(.9,.9),(.9,2.7),(-.9,2.7))]


def find_star(frame):
    """Find a hollow gold outline around a small gold core, not a solid pad.

    FOV truncation is rejected; another overlapping field may see the
    complete outline. No simulator coordinates or labels are used.
    """
    rgb=frame['rgb'].astype(np.int16)
    n=rgb.shape[0]
    pitch=frame['field_width_m']/n
    gold=(rgb[:,:,0]-rgb[:,:,2])>22
    labels,_=ndimage.label(gold,np.ones((3,3),bool))
    for i,region in enumerate(ndimage.find_objects(labels),1):
        if not region or any(p.start<1 or p.stop>=n for p in region):continue
        if not all(325e-6<(p.stop-p.start)*pitch<460e-6 for p in region):continue
        ring=labels[region]==i
        if not .06<ring.mean()<.31:continue
        # The star has a distinct smaller central island. Its centroid
        # gives a finer estimate than the axis-aligned hull of a rotated star.
        yy,xx=np.nonzero(ring)
        y,x=yy.mean()+region[0].start,xx.mean()+region[1].start
        core=labels[int(round(y)),int(round(x))]
        if not core or core==i:continue
        inner_y,inner_x=np.nonzero(labels==core)
        if not (12<len(inner_x)<len(xx)):continue
        x,y=inner_x.mean(),inner_y.mean()
        return ((x+.5-n/2)*pitch,(n/2-y-.5)*pitch)
    return None
