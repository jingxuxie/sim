# Cryostation spectroscopy

Open a live optical table. No installation or port forwarding is needed.

| Setup | Experiments | Start here |
|---|---|---|
| [Montana Cryostation](https://jingxuxie.com/sim/optics/?setup=montana) | Ti:sapphire → OPO, 532 nm DPSS, lamp and LED illumination; power, imaging, photon counting, two collection fibers and spectroscopy | [Side window & sample](https://jingxuxie.com/sim/optics/?setup=montana&view=sample) |
| [attoDRY2100 · free space](https://jingxuxie.com/sim/optics/?setup=atto-free) | InSight X3+, elevated transfer tubes and pinhole relay; FLIR, CCD/CMOS, streak and GEMINI/APD detection | [Raised board](https://jingxuxie.com/sim/optics/?setup=atto-free&view=board) |
| [attoDRY2100 · fiber](https://jingxuxie.com/sim/optics/?setup=atto-fiber) | Patch the DPSS or SolsTiS into the raised board, rotate the retarders and collect through fiber | [Circular polarization at the sample](https://jingxuxie.com/sim/optics/?setup=atto-fiber&route=2&view=board) |

The [diagram and hardware guide](REFERENCES.md) maps each path to searchable
component names and lists the dimensions, focal lengths, manufacturer drawings
and assumptions. The two attoDRY entries are alternative installations of the
same main table. The free-space version has three periscopes; the fiber version
keeps the main rail, but routes collection into a spectrometer side slit.

## Operating the table

1. Choose an **Experiment** to align a measurement path and monitor its detector.
   **Reset** restores that experiment. Select another detector independently.
2. **Follow signal path** shows the ordered surfaces from source to detector.
   Use the arrows or jump to a surface. When a detector goes dark, its last
   illuminated route remains available. You can also click any part, double-click
   to inspect, or search by component name or type.
3. Adjust the mechanisms. **Fine** shortens the slider range; number fields
   keep the full travel. On a post, expand **Post height**, loosen the screw,
   move the post and tighten it again. Mirror controls turn the two rear screws
   (one turn ≈ 0.477° mirror tilt). Each wheel slot accepts a band, optical
   density, both or neither. Turn the wheel to a slot to change its contents.
4. Expand **Beam & polarization** for power, beam radius, offset and the
   polarization ellipse of a selected incoming or outgoing beam.
   **Paths to show** separates excitation, reflection and emission. Arrows
   can point both ways on the same line. Path colors identify branches and
   include invisible wavelengths; displayed widths are enlarged for visibility.
5. **Sample** opens the cryostat cutaway. **Cutaway** also removes the
   spectrometer lids. **Panels** shows the blackout shields. **Contact shapes**
   replaces the detailed parts with MuJoCo contact surfaces. These are view
   controls only. The three Blender stills show fixed poses.

For example, on the fiber table set the half-wave plate to 0° and rotate the
quarter-wave plate from 0° through 22.5° to 45°. The outgoing polarization
changes from linear to elliptical to circular. On Montana, select **White light
· FLIR**, open **Sample** and move sample Y by 0.04 mm to see defocus. On
attoDRY the focus axis is Z.


## Native MuJoCo / robot experiments

Install Python with `mujoco`, `numpy`, `scipy` and `Pillow`. The optical
solver requires Node.js on the path (or set `NODE_BIN` to its executable).
Run in this directory:

```python
from lab import Lab

lab = Lab.load("atto-fiber", visual=True)
lab.set({"quarter.rotate": 45})
measured = lab.trace()
print(measured["signals"]["cryo.sample"]["stokes"])  # I, Q, U, V
lab.set({"quarter.screw": 90})
lab.set({"quarter.height": 2.0})
lab.set({"quarter.screw": 0})
lab.step(10)
```

Use `Lab.load(name)` to omit visual meshes. The model and data are standard
MuJoCo objects in SI units. `set` (also the browser sliders) imposes a manual
pose in mm/degrees, synchronizes followers and checks locks; it is not a robot
policy. For physical manipulation apply forces or robot actuators and use
`step`, which integrates at 2 ms, updates the lock constraints and reads the
resulting joint positions. `trace()` takes the current measured poses and
`lab.settings` as input; `lab.reset(i)` selects a preset. Pure Node and browser
code can call [trace.mjs](trace.mjs) directly.

[The native test](../tests/optics-native.py) adds a fingertip to the MJCF and
moves an iris by contact. Components are fixed to the table at their bases,
with separate contact solids on movable parts. Mass, inertia and friction are
estimates. Height locks use a 60° release threshold. Table holes are rendered
on a solid surface except for the opening above the attoDRY probe. Screws
fastening bases to the table, cables and hoses are not removable or deformable
robot targets. Iris leaves and slit blades are visual followers.

For a standalone visual model, save `Lab.load(name, visual=True).xml` to
a file. Load keyframe `aligned`. Outside `Lab`, you must update the lock
equalities and visual followers when you step; see [lab.py](lab.py) and
[native.py](native.py). MuJoCo geom group 3 contains contact surfaces.
To rebuild portable data run `python lab.py`. To generate an editable Blender
scene and stills use, e.g., `blender -b -P render.py -- montana --blend montana.blend`.

## Scope

The solver follows specular rays and Gaussian beam widths through finite
stops and ideal thin optics. The two orthogonal polarization components
travel together; independent sources combine incoherently. A quarter-wave
plate can make linear light circular or elliptical. The plates and fibers
are ideal; sample emission is unpolarized. Model defaults include a synthetic
4 µm emitting region centered at 720 nm, 3 nm linewidth, 0.1% collected
photon yield and 4% elastic reflectance. FLIR images use a synthetic sample
with focus-dependent blur. APD reports incident photons per second. The
GEMINI model uses ideal interference; the streak branch shows the spectrum
at its sensor, without time-resolved streak electronics. Choppers support
stationary phase and exposure averaging. The g² branch ends at the fiber.

This is a lab alignment and manipulation model. It does not predict the
sample's actual spectrum, cryogenic temperature, magnetic field, aberrations,
scattering or detector calibration.

[Clearance report](data/clearances.json) · [Native checks](../tests/optics-native.py) ·
[Beam model checks](../tests/optics-trace.mjs) · [MuJoCo measurement paths](../tests/optics-paths.mjs)
