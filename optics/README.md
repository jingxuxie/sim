# Cryostation spectroscopy

[Browse the 100 optics tasks and demos](https://jingxuxie.com/sim/optics/tasks/).

Open a live optical table. No installation or port forwarding is needed.

| Setup | Experiments | Start here |
|---|---|---|
| [Montana Cryostation](https://jingxuxie.com/sim/optics/?setup=montana) | Ti:sapphire → OPO, 532 nm DPSS, focused broadband light and imaging LEDs; power, imaging, photon counting, two collection fibers and spectroscopy | [LED 2 + broadband · Camera](https://jingxuxie.com/sim/optics/?setup=montana&route=8) |
| [attoDRY2100 · free space](https://jingxuxie.com/sim/optics/?setup=atto-free) | InSight X3+, elevated transfer tubes and pinhole relay; camera, CCD/CMOS, streak and GEMINI/APD detection | [Raised board](https://jingxuxie.com/sim/optics/?setup=atto-free&view=board) |
| [attoDRY2100 · fiber](https://jingxuxie.com/sim/optics/?setup=atto-fiber) | Patch the DPSS or SolsTiS into the raised board, rotate the retarders and collect through fiber | [Circular polarization at the sample](https://jingxuxie.com/sim/optics/?setup=atto-fiber&route=2&view=board) |

The [diagram and hardware guide](REFERENCES.md) maps each path to searchable
component names and lists the dimensions, focal lengths, manufacturer drawings
and assumptions. The two attoDRY entries are alternative installations of the
same main table. The free-space version has three periscopes; the fiber version
keeps the main rail, but routes collection into a spectrometer side slit.

## Optics benchmark

Choose **Start task** for manual operation or **Live demo** for a narrated
sequence of instrument actions. Use **Pause**, **Step**, or change the speed.
You can take over a demo; the result is marked assisted. **Restart** clears
the readings and starts a fresh manual attempt. **Free play** removes task
restrictions. The URL specifies the bench, task ID and seed. Seeds change
selected alignment errors, tap positions, wavelengths and targets; calibration
protocols with fixed inputs are identical across seeds.

| Table | Tasks | Example |
|---|---:|---|
| [Montana](https://jingxuxie.com/sim/optics/tasks/?setup=montana) | 47 | [Build and test a six-part iris](https://jingxuxie.com/sim/optics/?task=mt.kit-build&seed=11&demo=1) |
| [attoDRY · free space](https://jingxuxie.com/sim/optics/tasks/?setup=atto-free) | 26 | [Recommission a spatial filter](https://jingxuxie.com/sim/optics/?task=af.spatial-bench&seed=11&demo=1) |
| [attoDRY · fiber](https://jingxuxie.com/sim/optics/tasks/?setup=atto-fiber) | 27 | [Recover circular excitation](https://jingxuxie.com/sim/optics/?task=ab.circular-recovery&seed=11&demo=1) |

**Goal & checkpoints** lists tolerances and links to the task components.
Measurements use the selected monitor: select it, then press **Record**.
Recorded checkpoints must occur in the stated order. Live checks (such as
signal, beam offset or lock state) must hold together at the end. Partial
score is the fraction passing; a failure scores zero. **Save result**
downloads the status, seed, readings and adjusted joint values in JSON.
Open **Recorded readings** to export a camera frame (PNG) or the measured
and expected spectrum (CSV, mW per bin). The three featured experiments
also have [videos from seed 11](tasks/video/).

Most short tasks isolate a few controls and hold the rest fixed, so raising
the source power or changing the specimen cannot substitute for alignment.
In the mount and assembly tasks, use the 5 mm screwdriver or Allen key on
the mounting screws. Example sequences with independently playable subtasks:

- **Build an iris**: `mt.kit-foot` → `mt.kit-fork` → `mt.kit-bolt` →
  `mt.kit-post` → `mt.kit-head`. The full build starts from a closed drawer.
  `mt.kit-remount` starts on the wrong tap; `mt.kit-stow` reverses the build.
- **Prepare a weak spectrum**: `mt.card`, `mt.read-power`, `mt.fragile`
  and `mt.linear-angle` practice skills combined in `mt.commission`.
- **Find a peak**: `mt.peak`, `af.peak` and `ab.peak` use different optical
  paths. The baseline measures both sides of a nonzero optimum and returns
  to the brighter reading.

In sample-protection tasks, **Peak** sums `2 P / (π w²)` for incident beams
at the sample, with power P in mW and Gaussian radius w in µm. This is a
conservative upper bound for separated spots. Exceeding the displayed
limit fails the attempt until restart. Limits are illustrative instantaneous
thresholds, not measured burn limits or a thermal/dose model. Guided
commands are evaluated at their observed poses; native contact runs check
every integration step. The CCD also accounts for the imaging light that
actually enters its wavelength window; try
[weak PL under LED illumination](https://jingxuxie.com/sim/optics/?task=mt.led-background).

The [catalog](tasks/catalog.mjs) contains executable checkpoints, starting
states and annotated demos. Run `node tasks/run.mjs --list` to list IDs or
`node tasks/run.mjs --seed=11 --trace mt.commission` for an action-by-action
MuJoCo WASM report. Omit the ID to run all tasks. See
[native MuJoCo](#native-mujoco--robot-experiments) for Python and contacts.

## Operating the table

1. Choose an **Experiment preset** to align a measurement path and monitor
   its detector. **At sample** shows the current illumination, even after
   you move a mirror. **Reset** restores the preset.
2. **Follow signal path** shows the ordered surfaces from source to detector.
   Use the arrows or jump to a surface. If light is outside the detector's
   wavelength window you can still follow its route; if the path is broken,
   its last illuminated route remains available. In Live 3D, click a light
   source to switch it **On / Off**, or a flip mount to move it **In / Out**.
   Shift-click to select without switching; double-click to inspect. Click
   the InSight housing for both outputs or an aperture for just that output.
   The OPO output requires light from the Ti:sapphire pump.
3. Adjust the mechanisms. **Fine** shortens the slider range; number fields
   keep the full travel. Mirror controls turn the two rear screws
   (one turn ≈ 0.477° mirror tilt). Each wheel slot accepts a band, optical
   density, both or neither. Turn the wheel to a slot to change its contents.
4. Expand **Beam & polarization** for power, beam radius, offset and the
   polarization ellipse of a selected incoming or outgoing beam.
   **Paths to show** separates excitation, reflection and emission. Arrows
   can point both ways on the same line. Soft white paths show imaging LEDs.
   A thin white line shows the focused broadband source, and thin colored
   lines show lasers. Cyan marks reflection
   and blue marks emission from the sample. Colors identify channels even
   for invisible wavelengths; widths are enlarged for visibility.
5. **Sample** opens the cryostat cutaway. **Cutaway** also removes the
   spectrometer lids. **Panels** shows the blackout shields. **Contact shapes**
   replaces the detailed parts with MuJoCo contact surfaces. These are view
   controls only. The bench renders show fixed poses. The
   [optics close-up](https://jingxuxie.com/sim/optics/?view=hardware) places
   three assemblies side by side for comparison, with links to their live benches.

For example, on the fiber table set the half-wave plate to 0° and rotate the
quarter-wave plate from 0° through 22.5° to 45°. The outgoing polarization
changes from linear to elliptical to circular. To see defocus on Montana,
open [Sample](https://jingxuxie.com/sim/optics/?setup=montana&route=8&view=sample)
and move sample Y by 0.04 mm. On attoDRY the focus axis is Z.

Open [LED 2 + broadband · Camera](https://jingxuxie.com/sim/optics/?setup=montana&route=8)
in **Plan** view. Click the upper source to remove the bright spot. Click
the lower-left LED 2 to remove the flake image. The upper source follows
the excitation rail; LED 2 joins it near the cryostat. **LED 2 combiner**
is In; **Select DPSS**, **Select OPO** and **Select detection train** are Out.
LED 1 at the lower right is off.

![Simulated camera at fixed focus and exposure: upper source only, LED 2 only, both](data/flir-broadband.png)

Open [LED 2 + DPSS · Camera](https://jingxuxie.com/sim/optics/?setup=montana&route=7)
to see the flake and the focused laser spot. **Imaging** frames both LEDs,
the cryostat window and camera. Click LED 2 on the left to turn it off:
only the spot remains. A blue arrow toward LED 2 shows light returning
from the sample, even when the LED is off. Turn LED 2 back on and switch
off the 532 nm DPSS to inspect the flake without the spot. For this route,
keep **LED 2 combiner** In and **Select detection train** Out.

[Compare the DPSS and LED 2 camera images](data/flir-illumination.png).

On Montana, switching **Select DPSS** out and **Select OPO** in replaces
the 532 nm pump with 1150 nm light. The simulated sample cannot generate
720 nm emission with that pump. Its reflection (cyan) reaches the slit but
falls outside the default 665.7–774.3 nm CCD window. Restore the DPSS to
see emission (blue), or use **Adjust grating** to center the simulated
spectrometer on the reflection. The model does not include the wavelength
response of a specific CCD.

### Align with a viewing card

Open [Tools](https://jingxuxie.com/sim/optics/?setup=montana&view=tools)
to see both stands. All three benches have the same four hex tools and
three [Thorlabs laser viewing cards](REFERENCES.md#laser-viewing-cards).
[See the rendered close-up](data/tools.jpg).

1. Choose **VRC2** or **VRC3** for the 532 nm DPSS. Select a **Beam location**
   and **Place card**, or **Pick on path** and click a ray in the 3D view.
   The list includes the aligned preset locations so you can recover a lost
   beam. Choose the incident direction for a shared excitation and return path.
2. **Adjust mirror** opens the preceding steering mirror. Use the two rear
   screws to move the bright spot onto the monitor’s center cross. The
   card stays fixed; its x and y readout remains visible while you turn.
   The two outer crosshairs are printed on the card. Under **Position &
   orientation** you can move the pad along or across the beam and rotate
   the grip to clear surrounding hardware.
3. **Return card** restores the path and the previous detector. The card
   blocks the path even if the beam is out of band or hits the black grip.
   For example, **VRC7** responds at 1150 nm but stays dark at 532 nm.

### Work with a screwdriver or Allen key

Click either [rear mirror adjuster](https://jingxuxie.com/sim/optics/?socket=ex1.tip)
or expand **Mirror drivers & post**. **Advance** turns the red 5/64″
(2 mm) driver clockwise and **Back out** reverses it. Changes to the
two independent adjusters steer the beam; watch the spot or detector as
you turn. The default increment is 5° of screw rotation.

Open the [Montana iris lock](https://jingxuxie.com/sim/optics/?socket=entry.screw)
or click a screw head. Under **Post & bolts**, choose a socket, a 5 mm
driver and a turn angle. **Loosen** seats the bit and backs the screw out;
**Tighten** reverses it. **Park** returns the tool to the tray. The red
2 mm and blue 5 mm screwdrivers are 145 and 172 mm long, respectively.
Where a handle won't fit, choose **Allen key**. If a turn stops at nearby
hardware, use **Key angle** to reseat the short leg in another of six
orientations. The viewer checks the insertion and samples the turn for
collisions; it does not plan a robot's approach from the tray.

The post lock releases at 60°. An unsupported post slides to its lower stop,
faster as you loosen it. Switch on **Support post** to catch or lift it,
set its height, and tighten the screw before withdrawing support. Turning
the fork bolt does not release the height lock. Cage rods fix the height of
the optics carried on them. The browser guides the driver and computes
passive descent between commands; the clock pauses when the tab is hidden.

On 12 Montana mounts and 11 on each attoDRY bench, you can also move
the whole pedestal horizontally. For example, select the
[entrance iris fork bolt](https://jingxuxie.com/sim/optics/?socket=entry.clamp),
then **Loosen** by 90°. Use **Fork slide** and **Swivel about bolt** to
move in XY. Watch the pedestal coordinates and the beam offset; tighten
the bolt to hold the new position. The bolt stays in its threaded hole.
Guided movement checks for collisions in increments of about 1 mm or less.

Try the [DPSS flip mirror](https://jingxuxie.com/sim/optics/?part=pump_pick),
[six-position wheel](https://jingxuxie.com/sim/optics/?part=nd1),
[rotation mount](https://jingxuxie.com/sim/optics/?setup=atto-fiber&part=quarter)
and [continuous ND dial](https://jingxuxie.com/sim/optics/?setup=atto-free&part=vnd).

### Assemble an alignment iris

[Build from six parts](https://jingxuxie.com/sim/optics/?task=mt.kit-build) ·
[Relocate a misplaced iris](https://jingxuxie.com/sim/optics/?task=mt.kit-remount) ·
[Open drawer](data/montana-drawer.jpg) · [Assembled mount](data/montana-iris.jpg)

In Montana free play, click the [drawer](https://jingxuxie.com/sim/optics/?setup=montana&part=drawer)
front or handle in Live 3D to slide it out or back in. Click a stored part
to select it. You can also find the drawer under **Tools → Parts drawer ·
alignment iris**. It sits under the front edge of the table. The installation site is
between the two polarization rail mirrors.

1. **Block excitation** and **Open drawer**. Choose the middle tap at
   (825, 300) mm. **Pick up** and **Fit part** place the PH3E pedestal
   35 mm west of the tap. Fit the CF125 fork, washer and M6 × 12 screw.
2. Select **Fork bolt** and **Tighten** by six turns. **Park** the
   screwdriver. Under **Post lock**, loosen the thumbscrew by 90° and
   park the driver. Fit the TR3 post and then the ID25 iris.
3. **Support post**, set its height to 0 mm relative to the 130 mm
   beam, tighten the thumbscrew and withdraw support. **Aperture**
   adjusts the lever; 50.5° gives a 5 mm opening. Park the driver,
   close the drawer and unblock excitation. Either neighboring tap
   offsets the bore by 17.7 mm and the housing intercepts the beam.

The [assembly exercises](tasks/assembly.mjs) also cover the individual
installation steps, post slip, aperture transmission and teardown. The
drawer and its contents are additions for the benchmark.

## Native MuJoCo / robot experiments

[Download the benchmark](https://jingxuxie.com/sim/optics/benchmark.tar.gz)
and extract it in an empty directory. It includes the three models, Python
runner, WASM engine, task definitions and baseline programs. Use Node.js 22
or later. Run the commands below from the extracted `optics/` folder.

Install Python with `mujoco`, `numpy`, `scipy` and `Pillow`. The optical
solver requires Node.js on the path (or set `NODE_BIN` to its executable).
From this directory, list the tasks or replay one or all of the guided demos:

```sh
python benchmark.py --list
python benchmark.py mt.recommission --seed 11 --trace
python benchmark.py --seed 11
```

Use the [task runner](benchmark.py) for a scripted policy. It keeps a Node
process open to evaluate the native MuJoCo poses with the same optical
solver, capture rules and success criteria as the browser:

```python
from benchmark import Benchmark

with Benchmark() as env:
    env.reset("mt.read-power", seed=11)
    env.act({"q": {"meter_pick.flip": 0}})
    env.act({"capture": "meter.optic"})
    print(env.report["records"][-1]["power"])  # mW
    print(env.act({"q": {"meter_pick.flip": 90}})["status"])
```

For physical manipulation use `Benchmark(contact=True)`. After reset, write
robot actuator controls to `env.lab.data.ctrl` and call `env.step(n)`.
This advances and scores **each 2 ms step**, stopping at the first failure
or success. Only monitor captures and task-permitted settings remain
available through `act`. Pass `lab=Lab(spec, robot_xml)` for a custom
workcell retaining the bench joint names and aligned keyframe. The supplied
optics models have no robot. See the [contact scoring test](../tests/optics-benchmark.py)
for a driver turned by external torque and an overexposure while the chopper opens.

The demos use guided commands and score their endpoints. They are neither
robot trajectories nor evidence of grasp feasibility. Python has privileged
access to the model, settings, demo and scorer. For agent evaluation, expose
only the allowed controls and observations; keep reset, direct pose writes
and demo commands outside the policy.

To evaluate a trusted local **fixture** policy, run
`python evaluate.py ../tests/optics-policy.py mt.peak --seed 11 --count 5 --max-commands 16`.
Replace the [example](../tests/optics-policy.py) with a file defining
`policy(obs)`. It receives a copy of the task goal, controls, current
state, signals, report with captured readings, step, remaining budget
and last error. Return one action, such as `{"capture":"spec.ccd"}`.
Each command counts, including invalid attempts. The demo and setup
sequence are withheld; the policy cannot request a reset or invoke the
demo’s best-reading helper. [The evaluator](evaluate.py) reports results
for each task and seed, plus the overall success rate.

For free operation without a task:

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

To back out a vertical fork bolt by contact, start the 5 mm screwdriver in the
socket and apply torque to the driver body:

```python
from lab import Lab
from drivers import seat, park

lab = Lab.load("montana")
seat(lab, "entry.clamp", "long")
grip = lab.model.body("long.root").id
lab.data.xfrc_applied[grip, 5] = 0.002  # N m around world +Z
lab.step(120)
print(lab.value("entry.clamp"), lab.value("entry.clamp_lead"))  # deg, mm
lab.data.xfrc_applied[grip] = 0
park(lab, "long")
```

Each [hex tool](drivers.py) has a free joint. For 2 mm sockets, `seat`
tries the screwdriver (`fine`), then the L key (`allen2`). For 5 mm sockets,
it tries `long` then `allen5`. Specify a tool and, optionally, a hex index
from 0 to 5, e.g. `seat(lab, "opo_turn.clamp", "allen5", index=0)`.
`seat` releases the tray's weld and places the bit
in a socket, rejecting a size mismatch or an obstructed pose. It does
not weld the bit to the screw or plan an approach.
For a pickup task, disable the stand weld directly, e.g.
`lab.data.eq_active[lab.model.equality("long.park").id] = 0`.
`park` restores the tool pose and weld. The driver in the example seats under
its own weight. For a horizontal post screw, the grasp must support the tool
and keep the bit engaged as the head advances. [The native
test](../tests/optics-native.py) steers a mirror and operates a post and
fork bolt by applying forces and torques only to the appropriate tool.

To check a steering mirror with a [viewing card](cards.py):

```python
from lab import Lab
from cards import place, park

lab = Lab.load("montana")
gap = next(s for s in lab.trace()["segments"]
           if s["from"] == "ex3.optic" and s["to"] == "ex4.optic")
place(lab, "vrc2", gap, fraction=0.5)
lab.set({"ex3.tip": 90})
print(lab.trace()["signals"]["vrc2.optic"]["uv"])  # mm from pad center
park(lab, "vrc2")
```

The browser holds a placed card still. In a native contact task, the card is
free and needs support once you call `step`. The monitor labeled **Camera**
uses the existing site ID `flir.optic` for compatibility with saved scripts.

For the mirror adjusters (`.tip`, `.tilt`), positive is clockwise from
the head and advances 0.3175 mm per turn. For the mounting screws,
positive is counterclockwise and backs the head out 1 mm per turn.
The post lock (`.screw`) is captive at two turns;
the fork bolt (`.clamp`) at six. Releasing the post lock by 60° lets the post
slide under gravity. The slide has less drag as the screw backs out, and
tightening below 60° locks the current height. A gripper can lift or support
the released optic by contact. The fork bolt does not control post height.
On [movable bases](mounts.py), releasing it by 60° unlocks `.slot` (radial
distance relative to the aligned position) and `.arc` (angle around the
tap). Their swept area depends on the 31.5 mm slot and ±20° swivel.
A joint coupling maintains the optical heading; push the sleeve by
contact to slide it on the table. Retightening clamps both joints at the
new position. The other installed bases remain fixed. Mass, inertia, screw
resistance, release threshold and slip rates are estimates.

The [Montana kit](assembly.py) has six free bodies. For contact operation
use `lab.assembly.undock("kit_holder")` after opening the drawer. Move
the part with a gripper, then call `lab.assembly.dock("kit_holder", tap=300)`.
Docking enables a weld only within 0.35 mm and 1° of the mating pose and
with less than 0.03 mm penetration. Neither call moves a part. For the
other five parts use the same operations; `dock(id, storage=True)` secures
a part in its drawer compartment. `lab.assembly.target(id)` returns the
expected position (meters) and quaternion (w, x, y, z).

In the guided demos, transfers check intermediate poses including sideways
insertion of the fork. The fixture indexes each part while the next is
placed. Welds approximate the stud connection and hold partly assembled
pieces; joint coupling models the bolt pitch. They do not simulate thread
engagement, strip-out or a robot grasp. The three kit taps have 6.2 mm
square contact bores 12 mm deep. Other taps are rendered on solid surfaces.
The attoDRY probe opening is physically open. Cables and hoses are fixed.
Iris leaves and slit blades are visual followers.

For a standalone visual model, save `Lab.load(name, visual=True).xml` to
a file. Load keyframe `aligned`. Outside `Lab`, update the lock equalities,
slide damping, gravity compensation and visual followers as you step; see [lab.py](lab.py) and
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
photon yield and 4% elastic reflectance. Camera images use a synthetic sample
with focus-dependent blur.

The two white sources in the Montana camera example share an estimated
555 nm spectral center and 145 nm FWHM. The upper source starts as a
nearly parallel beam of 1.4 mm radius. The model propagates it through
the 75/125 mm relay and estimates the focal spot from the objective pupil,
defocus and transmitted bandwidth. It approximates the central diffraction
lobe by a Gaussian for a centered pupil. The resulting **~0.54 µm** radius
at focus assumes an ideal aligned system. Imaging LEDs instead add an
estimated **180 µm** source extent in quadrature with the focused radius.
These are Gaussian intensity radii at 1/e², not measured spot sizes.

The [spectrometer model](spectrum.mjs) estimates the instrumental full width
at half maximum (FWHM) from the image of the illuminated part of the slit,
residual spot blur, grating dispersion and pixel size. Narrowing the slit
trades throughput for resolution. Once the slit is wider than the beam,
opening it further does little. Passbands are ideal sharp edges. A broadband
return keeps its transmitted spectral shape, including cutoffs from filters
in series.

On the spectrum plot, **Readout** adds simulated photon and read noise to
the sum of the two model curves, **Source** and **PL**. **Inspect PL** zooms
in on the line and shows electrons per bin after subtracting the expected
background. Its shot noise remains. This view opens automatically for weak
lines; choose **Full spectrum** to see everything on the sensor. The estimate assumes
a 10 µs exposure, 30% quantum efficiency, 2,048 vertically binned columns
and 3 electrons RMS read noise per column. It omits sensor saturation and
wavelength-dependent gain. The noisy curve uses a repeatable Gaussian
approximation; scoring uses expected counts. For pumped PL, SNR is the
expected signal in one FWHM around the peak divided by the RMS noise from
signal, background and readout in that interval. Without pumped PL the
monitor uses the strongest non-LED line instead. LED background includes
reflection and LED-excited emission over the whole detector window. Only
light that reaches the sensor contributes. For example, on Montana with
**LED 2 combiner** In and the 532 nm pump at OD 3, turning off LED 2 raises
modeled PL SNR from 2.9 to 12.3 without increasing the pump power.

APD reports incident photons per second. The
GEMINI model uses ideal interference; the streak branch shows the spectrum
at its sensor, without time-resolved streak electronics. Choppers support
stationary phase and exposure averaging. The g² branch ends at the fiber.

This is a lab alignment and manipulation model. It does not predict the
sample's actual spectrum, cryogenic temperature, magnetic field, aberrations,
scattering or detector calibration.

[Clearance report](data/clearances.json) · [Native checks](../tests/optics-native.py) ·
[Beam model checks](../tests/optics-trace.mjs) · [MuJoCo measurement paths](../tests/optics-paths.mjs)
