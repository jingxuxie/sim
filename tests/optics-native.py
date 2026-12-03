"""Real contact and optional MJCF visuals. Run with Python + Node.js."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import xml.etree.ElementTree as ET
import numpy as np
from scipy.spatial.transform import Rotation
import mujoco as mj

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"optics"))
from lab import Lab, NAMES
from drivers import seat, park


def driver_occlusion(lab):
    """The upright handle cuts the meter beam, the L key clears it."""
    preset=next(i for i,p in enumerate(lab.spec['presets']) if p['detector']=='meter.optic')
    lab.reset(preset)
    seat(lab,'meter.clamp','allen5')
    power=lab.trace()['signals']['meter.optic']['power']
    assert power>0
    park(lab,'allen5')
    seat(lab,'meter.clamp','long')
    trace=lab.trace()
    assert 'meter.optic' not in trace['signals']
    assert any(s.get('blocked')=='long' and s['from']=='meter_l.optic' for s in trace['segments'])
    park(lab,'long')
    assert lab.trace()['signals']['meter.optic']['power']==power


def key_access(lab):
    """Crowded fork: reject the straight grip and an obstructed key orientation."""
    lab.reset()
    bolt='opo_turn.clamp'
    with np.testing.assert_raises(ValueError):
        seat(lab,bolt,'long')
    handle=seat(lab,bolt)  # Automatic fallback to the L key.
    assert lab.data.eq_active[lab.model.equality('long.park').id]
    assert not lab.data.eq_active[lab.model.equality('allen5.park').id]
    before=handle.qpos.copy()
    with np.testing.assert_raises(ValueError):
        seat(lab,bolt,'allen5',index=3)
    np.testing.assert_allclose(handle.qpos,before)
    seat(lab,bolt,'allen5',index=5)
    assert abs(before[3:] @ handle.qpos[3:])<.9
    assert not lab.data.ncon and lab.value(bolt)==0
    park(lab,'allen5')


def with_finger(lab):
    """One hinged external fingertip starts just clear of the iris handle."""
    m,d = lab.model,lab.data
    joint = m.joint("entry.lever").id
    anchor,axis = d.xanchor[joint],d.xaxis[joint]
    handle = d.geom_xpos[m.geom("entry.lever.1").id]-anchor
    tip = Rotation.from_rotvec(-.15*axis).apply(handle)
    xml = ET.fromstring(lab.xml)
    vec = lambda x: " ".join(map(str,x))
    finger = ET.SubElement(xml.find("worldbody"),"body",name="finger",pos=vec(anchor),gravcomp="1")
    ET.SubElement(finger,"joint",name="sweep",type="hinge",axis=vec(axis))
    ET.SubElement(finger,"geom",name="fingertip",type="sphere",pos=vec(tip),
                  mass=".03",size=".002",contype="1",conaffinity="0")
    key = xml.find("keyframe/key")
    key.set("qpos",key.get("qpos")+" 0")
    return Lab(lab.spec,ET.tostring(xml,encoding="unicode"))


def close_iris(lab):
    """Only the external finger is driven; the iris moves by contact."""
    lab.reset()
    m,d = lab.model,lab.data
    finger,handle = m.geom('fingertip').id,m.geom('entry.lever.1').id
    leaf = m.body_geomadr[m.body("entry.leaf0").id]
    old = d.geom_xpos[leaf].copy()
    power = lambda:lab.trace()['signals']['cryo.sample']['power']
    before = power()
    peak = 0.
    assert not d.ncon
    for _ in range(235):
        target = min(1.08,d.time*2.8)
        torque = .15*(target-d.qpos[-1])-.002*d.qvel[-1]
        d.qfrc_applied[-1] = np.clip(torque,-.005,.005)
        lab.step()
        for i,pair in enumerate(d.contact.geom):
            if set(pair)=={finger,handle}:
                force = np.zeros(6)
                mj.mj_contactForce(m,d,i,force)
                peak = max(peak,force[0])
    assert peak>.01 and 58<lab.value("entry.lever")<60.3
    assert abs(lab.value("entry.height"))<.01
    assert np.linalg.norm(old-d.geom_xpos[leaf])>.003
    after = power()
    assert .3<after/before<.93
    print(f"Iris: peak contact {peak:.3f} N, {lab.value('entry.lever'):.2f}°, "
          f"sample power {before:.4f} → {after:.4f} mW")


def lock_post(lab):
    lab.reset()
    k = lab.model.jnt_dofadr[lab.model.joint("entry.height").id]
    lab.data.qfrc_applied[k] = 3.0  # N upwards; enough to lift the iris.
    lab.step(25)
    assert abs(lab.value("entry.height"))<.01
    lab.set({"entry.screw":360})
    lab.step(60)
    height = lab.value("entry.height")
    assert 1<height<9
    lab.set({"entry.screw":0})
    lab.step(25)
    assert abs(height-lab.value("entry.height"))<.01

    # No applied forces: slip increases with release of the screw.
    drop = []
    for angle in (90,540):
        lab.reset()
        lab.set({"entry.screw":angle})
        lab.step(100)
        drop.append(-lab.value("entry.height"))
    assert .1 < drop[0] < drop[1]/3 and drop[1] < 3
    lab.set({"entry.height":-9.8})
    lab.step(120)
    assert abs(lab.value("entry.height")+10)<.03

    # A real contact should arrest descent even with the screw loose.
    lab.reset()
    site = lab.data.site("entry.optic")
    p = site.xpos + site.xmat.reshape(3,3) @ [-.011,0,-.0213]
    xml = ET.fromstring(lab.xml)
    ET.SubElement(xml.find("worldbody"),"geom",name="support",type="sphere",
                  pos=" ".join(map(str,p)),size=".0015",contype="1",conaffinity="0",
                  solimp=".997 .997 .001",solref=".004 1")
    supported = Lab(lab.spec,ET.tostring(xml,encoding="unicode"))
    supported.set({"entry.screw":540})
    supported.step(225)
    assert supported.model.geom("support").id in supported.data.contact.geom
    assert -1.8<supported.value("entry.height")<-1.3
    print(f"Iris drop in 200 ms: {drop[0]:.3f} mm at 90°, {drop[1]:.3f} mm at 540°. "
          f"Fingertip caught released iris at {supported.value('entry.height'):.3f} mm.")


def relocate_iris(lab):
    """An external plunger pushes the sleeve, not either alignment DOF."""
    lab.reset()
    xml=ET.fromstring(lab.xml)
    base=lab.data.body('entry.pedestal').xpos.copy()
    axis=np.array([-.8,.6,0])
    vec=lambda x:" ".join(map(str,x))
    finger=ET.SubElement(xml.find("worldbody"),"body",name="plunger",
                         pos=vec(base+[0,0,.035]-.017*axis),gravcomp="1")
    ET.SubElement(finger,"joint",name="push",type="slide",axis=vec(axis))
    ET.SubElement(finger,"geom",name="pad",type="sphere",size=".003",mass=".03",
                  contype="1",conaffinity="0",priority="1",solimp=".98 .98 .001",solref=".004 1")
    key=xml.find('keyframe/key')
    key.set('qpos',key.get('qpos')+" 0")
    lab=Lab(lab.spec,ET.tostring(xml,encoding="unicode"))
    d=lab.data
    bolt=d.body("entry.clampBolt").xpos[:2].copy()
    heading=d.site('entry.optic').xmat.copy()
    site=d.site('entry.optic').xpos.copy()
    for angle in (0,90,0):
        lab.set({"entry.clamp":angle})
        start=d.body('entry.pedestal').xpos.copy()
        for _ in range(60):
            d.qfrc_applied[-1]=np.clip(1100*(.008-d.qpos[-1])-28*d.qvel[-1],-3,3)
            lab.step()
        travel=np.linalg.norm(d.body('entry.pedestal').xpos-start)
        if angle:
            assert .003<travel<.010
            print(f"Unlocked fork moved {travel*1000:.2f} mm by contact without shifting the bolt.")
            assert abs(lab.value('entry.arc'))>1 and abs(lab.value('entry.slot'))>2
        else:
            assert travel<1e-5
        np.testing.assert_allclose(d.body("entry.clampBolt").xpos[:2],bolt,atol=1e-7)
        np.testing.assert_allclose(d.site("entry.optic").xmat,heading,atol=2e-4)
        np.testing.assert_allclose(d.site("entry.optic").xpos-site,d.body('entry.pedestal').xpos-base,atol=1e-5)
        assert abs(lab.value('entry.height'))<.01


def turn_by_contact(lab,bolt,tool):
    """Turn an unwelded driver and reverse it. Never apply force to a screw."""
    lab.reset()
    m,d = lab.model,lab.data
    handle = seat(lab,bolt,tool)
    assert not d.eq_active[m.equality(tool+".park").id]
    k = m.body(tool+".root").id
    pair = {k,m.body(lab.joints[bolt]["socket"]["body"]).id}
    body = d.body(k)
    start = Rotation.from_matrix(body.xmat.reshape(3,3))
    origin = body.xpos.copy()
    axis = start.apply([0,0,1])
    dt = m.opt.timestep
    force = np.zeros(6)
    name = lab.joints[bolt]['name']
    adjust = name in ('tip','tilt')
    pitch = .3175 if adjust else 1.  # mm per turn
    # A steering correction of 30 degrees already moves the spot by microns.
    # Mirrored signs exercise both sides of the nominal adjuster position.
    angle = {'tip':30,'tilt':-30}.get(name,90 if tool=='allen5' else 180)
    spin = -angle if adjust else angle  # CW is positive on a mirror dial.
    for turning in (True,False):
        peak,depth = 0.,0.
        for i in range(round(.605/dt)):
            # Compliant grasp at the tool COM. Follow the nominal thread
            # pitch with a smooth ramp, then hold briefly to measure backlash.
            t = min(i*dt/.56,1.)
            ramp = t*t*(3-2*t)
            turn = spin*(ramp if turning else 1-ramp)
            omega = spin*(1 if turning else -1)*6*t*(1-t)/.56
            goal = start*Rotation.from_rotvec([0,0,np.deg2rad(turn)])
            R = Rotation.from_matrix(body.xmat.reshape(3,3))
            offset = goal.apply(m.body_ipos[k])
            dp = origin+offset+.001*pitch*turn/360*axis-body.xipos
            dv = np.deg2rad(omega)*np.cross(axis,offset)-body.cvel[3:]
            dr = (R.inv()*goal).as_rotvec()
            dw = np.array([0,0,np.deg2rad(omega)])-handle.qvel[3:]
            d.xfrc_applied[k,:3] = m.body_mass[k]*(225**2*dp+450*dv-m.opt.gravity)
            d.xfrc_applied[k,3:] = R.apply(m.body_inertia[k]*(300**2*dr+600*dw))
            lab.step()
            for n,geoms in enumerate(d.contact.geom):
                if set(m.geom_bodyid[geoms])==pair:
                    mj.mj_contactForce(m,d,n,force)
                    peak = max(peak,force[0])
                    depth = max(depth,-d.contact[n].dist)
            assert abs(lab.value(bolt+"_lead")-pitch*lab.value(bolt)/360)<.01
        assert peak>.02 and depth<.00008
        assert abs(lab.value(bolt)-(angle if turning else 0))<(3 if adjust else 6)
        if adjust:
            # The measured optical pose must follow the contact-driven dial.
            uv=lab.trace()['signals']['cryo.sample']['uv']
            offset=uv[1] if name=='tip' else -uv[0]
            if turning:assert offset>.001
            else:assert abs(offset)<.0005
        print(f"{tool} × {bolt}: {lab.value(bolt):.1f}°, "
              f"{lab.value(bolt+'_lead'):.3f} mm, peak {peak:.2f} N")
    post = bolt.split('.')[0]+'.height'
    caught = lab.value(post)
    if bolt=="entry.screw":
        assert caught<-.3
    else:
        assert abs(caught)<.01
    d.xfrc_applied[k] = 0
    if bolt=="entry.clamp":
        # Release the grip. The vertical bolt bears the tool's weight;
        # it must not sink into the table independently of its rotation.
        lab.step(50)
        assert abs(lab.value(bolt+"_lead")-lab.value(bolt)/360)<.01
    park(lab,tool)
    lab.step(50)
    assert abs(lab.value(post)-caught)<.005


def iris_kit(lab):
    from assembly import STACK,HOLDER,FORK,WASHER,BOLT,POST,IRIS
    lab.reset()
    m,d,a=lab.model,lab.data,lab.assembly
    move=lambda op,k:a.act(dict(op=op,part=k))
    with np.testing.assert_raises_regex(ValueError,"Open drawer"):
        a.undock(HOLDER)
    # Pull the handle; the stored free bodies must travel with the tray.
    d.xfrc_applied[m.body('drawer.tray').id,1]=-5
    lab.step(80)
    assert lab.value('drawer.pull')>10
    np.testing.assert_allclose(d.joint(HOLDER+'.pose').qpos[:3],a.target(HOLDER,True)[:3],atol=.00035)
    lab.reset()
    lab.set({'drawer.pull':180})
    a.undock(HOLDER)
    with np.testing.assert_raises_regex(ValueError,"tolerance"):
        a.dock(HOLDER)
    a.dock(HOLDER,storage=True)
    move('pick',WASHER)
    with np.testing.assert_raises_regex(ValueError,"preceding"):
        move('place',WASHER)
    move('return',WASHER)
    for k in (HOLDER,FORK,WASHER,BOLT):
        move('pick',k)
        move('place',k)
    # Actually drive this removable bolt, with its shank inside the washer.
    seat(lab,BOLT+'.screw','long')
    grip=m.body('long.root').id
    d.xfrc_applied[grip,5]=-.002
    lab.step(100)
    d.xfrc_applied[grip,5]=0
    assert lab.value(BOLT+'.screw')<2159
    park(lab,'long')
    with np.testing.assert_raises_regex(ValueError,"six turns"):
        a.undock(BOLT)
    lab.set({BOLT+'.screw':0,HOLDER+'.screw':180})
    for k in (POST,IRIS):
        move('pick',k)
        move('place',k)
    lab.set({HOLDER+'.height':0,IRIS+'.lever':50})
    lab.set({HOLDER+'.screw':0})
    lab.step(90)
    z=lambda:1000*d.site(IRIS+'.optic').xpos[2]
    assert abs(z()-130)<.10
    assert lab.trace()['signals']['spec.ccd']['plPower']>85e-6
    # The installed ID25 must actually fall with its independently free post.
    lab.set({HOLDER+'.screw':180})
    trajectory=[]
    for i in range(15):
        lab.step(20)
        trajectory.append(z())
    assert max(np.diff(trajectory))<0 and 125<z()<129
    assert lab.trace()['signals']['spec.ccd']['plPower']<70e-6
    for k in reversed(STACK):
        if k==BOLT:lab.set({BOLT+'.screw':2160})
        move('remove',k)
        move('return',k)
    lab.set({'drawer.pull':0})
    assert a.observe()['parked']==list(STACK)
    print("Drawer handle, assembly interlocks, threaded bolt, iris slip and teardown OK")


def verify(name):
    bare = Lab.load(name)
    if name=="montana":
        for bolt,wrong in [('ex1.tip','long'),('entry.clamp','fine'),('ex1.tilt','allen5'),('entry.screw','allen2')]:
            with np.testing.assert_raises(ValueError):
                seat(bare,bolt,wrong)
            assert bare.data.eq_active[bare.model.equality(wrong+".park").id]
        driver_occlusion(bare)
        key_access(bare)
        lock_post(bare)
        relocate_iris(bare)
        iris_kit(bare)
        for tool in ("allen5","long"):
            for bolt in ("entry.screw","entry.clamp"):
                turn_by_contact(bare,bolt,tool)
        for tool in ('fine','allen2'):
            for bolt in ('ex1.tip','ex1.tilt'):
                turn_by_contact(bare,bolt,tool)
        bare.reset()
        bare = with_finger(bare)
    if name=="atto-fiber":
        # The cryostat is close behind the cold-axis iris. Reject the
        # whole guided move, including release, if the pedestal collides.
        old=bare.data.qpos.copy()
        with np.testing.assert_raises_regex(ValueError,"Mount obstructed"):
            bare.set({"cold_i.clamp":90,"cold_i.arc":6})
        np.testing.assert_array_equal(bare.data.qpos,old)
    full = Lab(bare.spec,bare.xml,visual=True)
    m,v = bare.model,full.model
    assert v.nq==m.nq and v.neq==m.neq
    np.testing.assert_array_equal(v.body_mass,m.body_mass)
    np.testing.assert_allclose(v.body_inertia,m.body_inertia)
    ids = np.flatnonzero(v.geom_group!=2)
    assert len(ids)==m.ngeom
    for key in ("geom_contype","geom_conaffinity","geom_pos","geom_quat","geom_size"):
        np.testing.assert_allclose(getattr(v,key)[ids],getattr(m,key))
    assert not np.any((v.geom_contype|v.geom_conaffinity)[v.geom_group==2])
    with TemporaryDirectory() as tmp:
        file = Path(tmp)/"scene.xml"
        file.write_text(full.xml)
        assert mj.MjModel.from_xml_path(str(file)).ngeom==v.ngeom
    if name=="montana":
        close_iris(full)
    print(name,"visuals, mechanics and standalone MJCF OK")


if __name__=="__main__":
    for name in NAMES:
        verify(name)
