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
    lab.data.qfrc_applied[k] = 1.25  # N upwards
    lab.step(25)
    assert abs(lab.value("entry.height"))<.01
    lab.set({"entry.screw":90})
    lab.step(19)
    height = lab.value("entry.height")
    assert 1<height<9
    lab.set({"entry.screw":0})
    lab.step(25)
    assert abs(height-lab.value("entry.height"))<.01


def verify(name):
    bare = Lab.load(name)
    if name=="montana":
        lock_post(bare)
        bare.reset()
        bare = with_finger(bare)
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
