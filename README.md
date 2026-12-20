# Quantum Lab instruments

**Open the lab: https://jingxuxie.com/sim/**

Hosted by GitHub Pages from [jingxuxie/sim](https://github.com/jingxuxie/sim).
The GitHub account’s existing custom domain supplies the public address.

Explore benchtop and cryogenic instruments, scanning probes and optical tables with **MuJoCo in your browser**.
No Python server, account, or VS Code port forwarding is needed. Each visitor has
their own simulation; this is not a shared remote desktop or a recorded animation.

## Furnished rooms

Compare seven furnished workstations with lab photos, zoom in on a tool or cable, and watch room tours and Panda demonstrations. **Instrument tasks** opens the corresponding live instrument simulator. [Explore Rooms](https://jingxuxie.com/sim/rooms.html)

For room physics, choose **Scene files → MuJoCo**, extract the ZIP, and load the `room/snapshot` keyframe in `room.xml`. The ZIP includes viewer and Python instructions. The Blender files contain editable still scenes with packed textures and cameras. Each setup has versions with and without two Panda arms.

Download the scene files and full-resolution media for each group. [Montana and attoDRY](https://github.com/jingxuxie/sim/releases/tag/lab-rooms-3) · [Nikon, Zeiss, transfer stage and wire bonder](https://github.com/jingxuxie/sim/releases/tag/lab-rooms-2)

## Fabrication and electronics

[Fifteen stations and 38 manipulation tasks](fabrication/index.html)
include an MLA150, an XETCH X3, two WAFAB wet benches, four numbered hotplates,
a spin coater, two plasma systems, wafer handling, glassware, dispensers,
a mirror mount, a lock-in amplifier, an SMA panel and a cryostat sample holder.
[Compare the previous and rebuilt coater and plasma systems.](fabrication/comparison.jpg)
The gallery opens on the full setup. Use **Full instrument**, **Working area**,
**Contact shapes**, **Rendered still** and **Rendered detail** below the view.
Choose **Rendered stills** to browse all angles. **Inspect pose in 3D** resets
the instrument, runs its bench controller to the selected moment and pauses.
Orbit the part, resume the task or take over with the manual controls.

In **Dual arms**, select **Shoulder · Auto** to center the active task.
On the XETCH this follows the hood handle, then the lid handle and the
exposed sample. Choose a specific part under **Aim shoulder camera**
to follow it as it moves. The D415 case swivels with its lens. The view
includes real obstructions such as hands and closed lids. The swivel
tracks kinematically with a fixed 42.5° vertical field of view.

Both arms use the manufacturer's joint spacing. I2RT lists an 802.7 mm
workspace range. The modeled YAM-7 and Sharpa tool point is 803 mm
from joint 1 with the arm straight. Reach varies with the hand pose.
The shared stand, adapters and 1200 × 800 × 900 mm support table
are design estimates. [I2RT specifications](https://i2rt.com/products/yam-7) ·
[Arm geometry](https://github.com/i2rt-robotics/i2rt/tree/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robot_models/arm) ·
[Hand geometry](https://github.com/sharpa-robotics/sharpa-urdf-usd-xml/tree/6eea427eb24189519f32b9f21674cd534d3f973c/wave_01)

[Dual arms](https://jingxuxie.com/sim/fabrication/robot/) opens the same equipment
with a YAM-7 Duo, two Sharpa Wave hands, wrist cameras and a swiveling shoulder camera.
The bench baselines use virtual grips or joint drives, not robot demonstrations.
Surfaces such as engraved markings, threads and cable jackets add visual detail;
MuJoCo uses simpler contact shapes. The etchers simulate chamber access, and
the coater simulates handling the lid and chuck. Open **Dimensions & sources** for the modeled pressures, loads and sizes.
The MLA150 has a vacuum chuck and pushbuttons. The X3 includes a weighted lid,
pump and vent control, and a rotating microscope with a focusable synthetic image.
Both wet benches have handheld DI water and nitrogen nozzles and a hotplate.

## Advanced instruments

[Explore seven configurations and 21 mechanical tasks](https://jingxuxie.com/sim/advanced/).
Inspect an assembled instrument, hide its housing or slide a section plane
through the mechanism. Try [withdrawing a sample carrier](https://jingxuxie.com/sim/advanced/?task=dilution.expose&view=follow)
or [exchanging a modular STM tip](https://jingxuxie.com/sim/advanced/?task=modular.exchange&view=follow).

Select **Play task** for a guided sequence, or operate two Panda grippers
on fixed stands or independent wheeled lifts. [Run the mobile STM policy](https://jingxuxie.com/sim/advanced/?scene=modular&task=modular.dock&mode=demo)
to watch a robot drive up, seat the head by contact and align the tip.
The [gripper contact test](https://jingxuxie.com/sim/advanced/?scene=dilution&mode=grasp)
compares a short arm motion with and without fingertip contact.
See the [robot policy interface and scoring rules](advanced/README.md),
[task definitions](advanced/tasks.json) and [reference drawings and model assumptions](advanced/SOURCES.md).

## Optical tables

[Browse 100 optics tasks and live demos](https://jingxuxie.com/sim/optics/tasks/).
Work from a single mirror adjustment to building an alignment iris,
restoring several shifted mounts or recording a low-power spectrum.
Each task has manual controls, scored checkpoints and a guided replay.

Operate the [Montana Cryostation](https://jingxuxie.com/sim/optics/?setup=montana),
or choose the [free-space](https://jingxuxie.com/sim/optics/?setup=atto-free&view=board)
or [fiber](https://jingxuxie.com/sim/optics/?setup=atto-fiber&view=board) board
on the attocube attoDRY2100. Eighteen free-play presets align illumination and
collection paths. Adjust an optic while watching the simulated camera,
detector or spectrum. **Follow signal path** locates the surfaces in order.
See the [operating and Python guide](optics/README.md) and
[photo, diagram and manufacturer references](optics/REFERENCES.md).

[![Free-space optics on the raised attoDRY2100 breadboard](optics/data/atto-free-detail.jpg)](https://jingxuxie.com/sim/optics/?setup=atto-free&view=board)

## Robot tasks

Open [Floor stands](https://jingxuxie.com/sim/?mode=stand) for ten dual-arm
setups outside a 1.20 × 0.80 m table. Start with
[two RealMan RM75-B arms and Sharpa Wave hands](https://jingxuxie.com/sim/?task=stand.bridge-rm75.bench.pick)
on a LingBot-Touch style crossbar. The same post, angled shoulder plates and
central **Mast camera** are available with Franka Panda, UR5e and YAM arms.
Other mounts include a [YAM-7 Duo with Wuji hands](https://jingxuxie.com/sim/?task=stand.yam7-wuji.nikon.pick),
Sharpa hands or Linear grippers, and two Pandas on independent posts.

Use **Workbench** to choose an open-table pickup or one of six instruments
with 43 tasks between them. **Full setup** shows the anchors. **Chip & edge**
shows the workpiece. For pickup, spread the spring tips to grip the two sides
or push the chip partly over the edge and pinch its rim from above and below.
These tasks use manual controls or a Python policy.

Open [Dual arms](https://jingxuxie.com/sim/?mode=dual) to land two probes
with Panda, UR5e or YAM arms, or operate the Nikon shutter and camera
selector with Panda grippers, a Wuji hand or a Sharpa Wave hand. Seven
other subtasks run with a second arm present or on
[single-arm benches](https://jingxuxie.com/sim/?mode=robot).
**Run robot** executes the reference through physical contact.
**Start manual** lets you switch arms and command the gripper or fingers.
Every robot wrist, overhead and mast camera models a RealSense D415. Under **Camera · Free orbit**, choose
[Right wrist](https://jingxuxie.com/sim/?task=stand.bridge-rm75.bench.pick&view=right_wrist)
to see through the lens, or
[Right wrist mount](https://jingxuxie.com/sim/?task=stand.bridge-rm75.bench.pick&view=right_mount)
to orbit the housing as the hand moves. Both wrists have these options.
On single-arm benches choose **Wrist camera** or **Wrist mount**.
All hands use a fitted wrist bracket, including YAM Linear grippers. Choose
[Above shoulders](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.access&view=overhead)
on a YAM-7 Duo to see across the worktop or
[Shoulder camera mount](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.access&view=overhead_mount)
to inspect its short mast. On other robots, choose
[Overhead](https://jingxuxie.com/sim/?task=stand.bridge-rm75.bench.pick&view=overhead)
to look straight down from 2.10 m above the worktop or **Overhead mount**
to inspect the fixed housing and ceiling bracket. Turn on **Contact shapes**
to see the collision surfaces of the cameras, arms, table and instrument.

Select **RGB**, [**2D depth**](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.place&view=overhead&output=depth)
or [**3D cloud**](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.place&view=overhead&output=cloud).
Save a PNG, depth in metres (.npy), or colored points in world coordinates (.ply).
Simulated depth uses visible geometry in the overlapping stereo fields at
0.45–10 m. Black pixels have no depth measurement; this is common near
the fingers. **Ideal depth** is a separate inspection mode for all visible surfaces.

[![D415 mount, RGB, depth and colored point cloud on the Cypher AFM](robotics/workcells/d415-views.jpg)](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.place&view=overhead&output=cloud)

Python agents can select a tabletop, pedestal or floor stand, position and yaw
for each arm and receive synchronized RGB-D. The 43 longer instrument
challenges accept robot policies; their fixture videos below are not
end-to-end robot demonstrations.

[Task goals, scoring and Python API](robotics/workcells/README.md) ·
[Native benchmark](robotics/workcells/panda-lab.tar.gz) ·
[Dual recordings](robotics/workcells/dual-examples.zip) ·
[Single recordings](robotics/workcells/examples.zip) ·
[Validation results](robotics/workcells/validation/)

## Full tasks

Choose **Run baseline** for a live demonstration, **Start manual** for the same
starting pose, or **Watch this task’s demo** for annotated close-ups. Each full
task ends with the chip back on the table. Each instrument also has shorter
exercises that end at a particular step, such as reading the meter or securing a slide.

| Open live | What counts as completing the experiment | Watch |
| --- | --- | --- |
| [Nikon](https://jingxuxie.com/sim/?task=nikon.star_pair&seed=11) | Focus on pads, search in XY, image the star at 5× and 100×, close the shutter. | [Video](https://jingxuxie.com/sim/assets/nikon/star_pair.mp4) |
| [Zeiss](https://jingxuxie.com/sim/?task=zeiss.star_pair) | Load a glass slide under the spring clip, set the lamp near 6 V, clear the filters, search and image at both powers. Separate the slide and chip and turn off the lamp. | [Video](https://jingxuxie.com/sim/assets/zeiss/star_pair.mp4) |
| [Transfer](https://jingxuxie.com/sim/?task=transfer.full) | Register two arrows at 20× within 10 µm and 0.25°. Verify focus on each plane without touching the glass. Vent the chuck and turn off the lamp. | [Video](https://jingxuxie.com/sim/assets/transfer/full.mp4) |
| [Probe station](https://jingxuxie.com/sim/?task=probe.full) | Center the two 200 µm pads, land both probes and read the simulated 1 kΩ load. Off-pad contact fails. | [Video](https://jingxuxie.com/sim/assets/probe/full.mp4) |
| [West·Bond](https://jingxuxie.com/sim/?task=bonder.full) | Hold 0.10–0.20 N at the handle for 40 ms at each pad. Lift to form an arc; stay below 10 mm/s during payout and 2 mm/s sideways during contact. | [Video](https://jingxuxie.com/sim/assets/bonder/full.mp4) |
| [Cypher AFM](https://jingxuxie.com/sim/?task=afm.full) | Lower the platform before releasing the scanner. Load the puck, close and latch, then reopen, retrieve the chip and secure both releases. | [Video](https://jingxuxie.com/sim/assets/afm/full.mp4) |

[Download all six native instruments](https://jingxuxie.com/sim/robotics/instruments.tar.gz).
The archive contains contact geometry, optical models, tasks, robot integration
examples and a command-line runner. **Benchmark downloads** in the viewer offers
measured pose trajectories and selected camera images for each instrument.

## Nikon: photograph the same star at 5× and 100×

[Open the full task, seed 11](https://jingxuxie.com/sim/?task=nikon.star_pair&seed=11) ·
[Watch the demonstration](https://jingxuxie.com/sim/assets/nikon/star_pair.mp4) ·
[Example 5×](assets/nikon/star-5x.png) and [100×](assets/nikon/star-100x.png) exposures

**Run baseline** moves the instruments in live MuJoCo. The view follows the action until
you orbit or select a close-up under **Inspect…**. **Start manual** gives you the same
starting state. Select **Untimed manual practice** first to learn without a deadline.
Practice still checks collisions, face contact and image quality. Copy the address bar
to share a starting task and seed. Each chip task has its own **Watch this task’s demo**
link; the recordings slow down short movements and show the camera and tool from up close.

| Task (prefix `nikon.`) | Goal | Time limit |
| --- | --- | ---: |
| `star_pair` | Load the stage, search for the star, capture both magnifications and return the chip. | 90 s |
| `pick` | Spread the tips, grip the two edges and lift. | 28 s |
| `place` | Set the chip on the black stage and withdraw the tips. | 48 s |
| `nudge` | Push an unreachable chip inward by its edge and capture at 5×. | 48 s |
| `illuminate` | Restore a dark, prealigned 100× camera and take an image. | 25 s |
| `find_star` | Find the star among the other pads and capture at 5×. | 35 s |
| `switch` | Capture at 5×, change lenses safely and capture at 100×. | 40 s |
| `clearance` | Lower the raised stage before leaving an empty socket for 5×. | 25 s |

The marked face must stay clean. In the full task, the tool and 10 mm chip start
separately on the table. The relaxed opening is about 7 mm. The tool resembles
[TDI 2A-SA tweezers](https://tdiinternational.com/products/2a-style-high-precision-tweezers).
The fixture moves the handle and opens the spring-loaded jaws. Friction
carries the free chip. Objective strikes and upper-face contact
fail the task on the first detected physics step (1 ms).

The chip sits directly on a continuous, opaque black stage. Light reaches the
patterned face from above through the objective. The camera sees reflected
light, so there is no window under the chip.

Open the shutter, seat the eye/camera bar and withdraw the filters. Camera shares
at the three stops are 0%, 80% and 100%; between stops, the two adjacent circular
mirror fields clip the image. Inserted ND4, ND8 and ND16 transmit 10⁻⁴, 10⁻⁸ and
10⁻¹⁶ respectively. Their transmissions multiply. At 100× all three must be out.
Lower the stage before rotating toward the longer 100× objective. At the rail
origin the four focus heights are 0 mm (5×), −0.25 mm (10×), +0.25 mm (20×)
and −4.76 mm (100×). The nominal 100× lens-to-chip clearance is 1 mm
on both microscopes. Objective offsets shift the image. Stage slope changes focus
as XY moves; the mechanical support remains flat.

**Take camera image** saves a 512 × 512 PNG when the chip is flat, the tips are
clear and the star is illuminated, centered and in focus for at least 100 ms.
Center/focus tolerances are 150/30 µm at 5× and 14/1 µm at 100×. A rejected
exposure gives a reason and can be retried. Select an accepted thumbnail to download it.

[Download the native MuJoCo benchmark](https://jingxuxie.com/sim/robotics/nikon-bench.tar.gz) ·
[Download eight measured pose trajectories and accepted images](https://jingxuxie.com/sim/robotics/nikon-examples.zip)

The native package contains contact geometry and imaging code; the web viewer
supplies textured artwork. In the extracted `nikon-bench/` folder, use Python 3.11:

```sh
python -m pip install -r requirements.txt
python bench.py --task nikon.star_pair --seed 11 --out captures
```

The microscope baselines focus on the pad pattern, then scan overlapping fields
and identify the hollow star and its inner island from camera pixels at 5×.
They use privileged state for handling, focus and fine corrections at high power;
the entire policy is neither vision-only nor an evaluation of a robot.
For robot evaluation, compose a robot with the supplied MJCF and use
`make_task(..., fixtures=False)` and `robot_step` as described in the archive.
The camera observation excludes the scoring coordinates. Distances, contact
properties and optical response are estimates, not measurements of a particular E1000.

## Use it

1. Choose an instrument or robot task. As soon as the 3D model appears,
   drag to orbit, scroll to zoom, or Shift-drag to pan. The model can show
   the nominal starting pose while physics loads. Once the controls are
   ready, the view follows the actual simulated pose.
2. Move the manual controls, or choose a task and select **Run baseline**.
   **Start manual** initializes the same seeded challenge for you to operate.
3. **Pause / Resume** controls simulation time. **Reset** returns to free exploration.
4. For microscopes, select **Enable microscope image** and choose the camera or
   eyepiece port. Focus, objective seating and light routing affect the image.
5. **Rendered still / Rendered detail** shows the high-resolution Blender artwork.
   **More rendered views** opens additional mechanism close-ups.
   **Full instrument / Working area** returns to the live 3D view.
6. **Contact shapes** overlays the actual MuJoCo collision geometry in orange.
   This shows where a robot can make physical contact, including the difference
   between detailed visible surfaces and simplified collision shapes.
7. **View quality → Live · full resolution** is the default. It keeps the
   same lighting and resolution during motion and at rest. Choose
   **Studio · detailed lighting** to see the surrounding parts reflected
   in the bench and objective barrels. Studio keeps full resolution during
   motion and refines the lighting when movement stops.
8. **Photo quality** pauses physics at the current measured pose
   and progressively traces soft shadows, reflections and light bounce. Drag to
   orbit; the view responds immediately and refines again after movement stops.
   Operating an instrument returns to the selected live quality and resumes live controls.
   Switching the quality selector back releases an automatic photo pause; a
   pause you requested yourself is preserved.

The 38 sample-task videos replay successful MuJoCo runs. The other seven tasks
are calibration and standalone tweezer exercises. The separate gripper movie
shows the earlier version of the transfer station.

The gallery remains visible without JavaScript. The browser loads the selected
scene and caches its files. Use a current desktop Chrome or Edge with WebAssembly
and WebGL enabled. The displayed clock measures simulation time. MuJoCo runs in
a separate worker at a 1 ms physics step regardless of the rendering mode.

### Lighting and reflections

**Live** uses a reflection map rendered by Blender Cycles from the lab bench.
It includes the room, three rectangular light sources and light reflected from
the worktop. The map is filtered for different surface finishes so brushed
metal catches a broader reflection than polished metal. Shadows follow the
moving objects. On a supported GPU, one surface also reflects nearby parts:
the robot worktop, the metal deck on a standalone bonder, transfer or probe
station, or the bench under the other instruments.
[See the change on the bonder and transfer station](validation/live-metal.jpg).
Dense rigid parts use fewer triangles only at a distance, when the
estimated difference is less than half a display pixel.
Move closer for the full mesh. This depends on viewing distance and zoom,
not motion. MuJoCo always uses the same contact geometry.

**Studio** adds soft shadows, glass and reflections of nearby objects once
the camera and mechanisms settle. A reflected camera captures the bench and
up to two instrument decks. On the Nikon, transfer station, Zeiss and probe
station, each objective also reflects nearby parts captured from a point near
its barrel. These captures refresh over several frames and approximate a
single reflection. Roughness and brushing direction affect how sharp it looks.

**Photo quality** pauses physics and traces multiple light bounces through
the current scene. It requires WebGL 2 floating-point targets. The image
refines up to 512 samples at about 1.5 megapixels. It retains the color,
roughness and normal maps but approximates brushed metal without directional
grain. Offline Blender stills use more bounces and stronger denoising.

All three modes use Blender 4.2.8's AgX Medium High Contrast look at
−0.15 EV. Live uses a compact color lookup table baked in Blender; Studio
and Photo use the full display transform. With software graphics, Live uses
an approximation of the studio highlights and colors, and skips multisampling
and mirror captures. Changing the lighting does not change the synthetic
microscope image or task score.

[Compare the previous live view, scene reflections, and matched Blender renders](validation/reflections3/comparison.jpg).
The [earlier lighting comparison](validation/lighting2/comparison.jpg) and
[previous Photo-quality comparison](validation/photo1/comparison.jpg) remain available.

## Instruments and tasks

| Instrument | Live mechanisms and tasks |
| --- | --- |
| Nikon Eclipse E1000 | Free chip, spring tweezers, geared XY knobs, coarse/fine focus, seven stations, shutter, camera/eye bar and ND filters; eight chip tasks and five calibration exercises |
| Dry-transfer station | Sample and glass stages, clamp and fine rotation, vacuum line and illuminator; noncontact alignment |
| Manual probe station | Chuck, two probe manipulators and microscope; pad alignment and measured two-tip contact/retraction |
| Zeiss Axioskop | Free slide, spring clip, XY and focus, four objectives, light routing, filter cassettes and lamp supply |
| West·Bond 7700 | Separate hand lever and wedge head with an estimated 8:1 equivalent coupling; alignment and two-pad contact sequence |
| Asylum Cypher S | Enclosure release, door, scanner release and drawer with interlocks; access and complete open/close cycle |
| TDI 2A-SA tweezers | Free tool resting on the mat, 7 mm resting gap, 10 mm patterned die and recessed receiving tray. Spread the tips, pinch the edges, lift and set down. |

The 45 baselines are instrument-level fixture controllers, not learned robot policies.
Success uses measured joint state, sites, contacts, force limits and held tolerances.
The chip is a free body: contact and friction carry it, not a scripted position update.

## Physics and robot contact

The instruments contain MuJoCo rigid bodies, masses, inertias, joints, friction
and collision shapes. Instrument bases are anchored to the bench. Most detailed
surface meshes are visual geometry; collision proxies approximate their surfaces.
The Nikon stand and Zeiss specimen holder use multiple convex contact hulls to
follow their concave openings. These hulls remain in the browser physics and in
the contact overlay; a single convex hull would incorrectly fill the openings.
The live lab and current robot download include 492 [additional collision shapes](robotics/workcells/surfaces/)
for the six instruments, including the transfer eyepieces and camera.
Use collision affinity bit 64 on custom robots to contact these surfaces.
The original fixture archives below predate this addition. Many
instrument-to-instrument contacts are suppressed. The orange **Contact shapes**
view exposes this coverage; it does not add collisions to decorative geometry.

The transfer, probe and Zeiss screw constraints use input-angle coordinates to
avoid numerical softness at very small metres-per-radian ratios. Estimated
holding friction remains passive when fixture actuators are disabled. These
properties have not been calibrated against laboratory torque/force measurements.
An [earlier passive-mechanics audit](validation/passive_mechanics.json) documented
optical-head and goniometer drift with drives disabled. The current gripper task
checks passive holding for its target micrometer; it does not calibrate every
instrument mechanism.

Transfer and probe focus wheels are coupled to the head slides. The Nikon
coarse/fine wheels use a powered encoder-to-focus abstraction. Use the native
runtime for interlocks, seal forces, detents and grading; loading an XML alone
does not run these behaviors.

For a stop with spacing `p`, offset `d` and peak load `A`, the restoring
force (torque for hinges) is `-A sin(2πd/p)`. Potential energy is
`Ap/(2π) × (1 − cos(2πd/p))`, approximately `½(2πA/p)d²` near a stop.
Friction, damping and external loads affect where the mechanism settles.
Use **Release** to disengage the fixture that holds the selected position.
The Zeiss clip has a return spring. When released near the open detent,
the AFM handle settles about 4.0° below horizontal under gravity.
See [release measurements](validation/bench9/detents.json).

In the [earlier parallel-gripper benchmark](robotics/README.md), a Panda gripper grasps
the transfer station's sample-X micrometer, turns it −15°, releases and retracts.
All instrument drives are removed. The linked current report gives the results
for three contact trials and nine paired causal controls on the corrected mount.
This particular native task uses a Cartesian wrist fixture. For an articulated
arm, open [the live transfer workcell](https://jingxuxie.com/sim/?task=robot.transfer.register). The earlier benchmark page
links commands, licensed geometry, measured trajectories and validation; its
downloadable archive contains the runtime and geometry.

**The moving blue vacuum line responds to contact.** A chain of spring
joints with mass, damping, collision capsules and anchored endpoints loads
the unlocked transfer stage. The live mesh follows the measured hose. Pressure
and contact friction hold the die while the port is covered. The permitted
travel with the hose attached is ±90° coarse plus ±2.5° fine. See the
[contact and drift measurements](validation/bench9/transfer-physical.json).
Other cables have no independent contact mechanics. The bond wire follows
the measured tip and pad anchors; the force and speed criteria model process
success and breakage, not wire deformation or ultrasonic welding.

## Earlier optical alignment and moving-part fit

The AFM inspection objective is centered on the docked specimen and cantilever
tip. The previous reconstruction missed the specimen by about 16.1 mm and its
lower barrel intersected the holder. The corrected lens mount, chip support and
tip leave a visible gap; the relay tubes and focusing sleeve have continuous
open bores. The sample puck rests on its support instead of resetting above it.
Choose **More rendered views → Objective and sample · front / top** or
**Objective and tip · side** to inspect the corrected construction.
[Compare the previous and corrected AFM alignment](validation/alignment6/comparison/afm-alignment.jpg).

Cantilever service requires withdrawing the scanner drawer at least 40 mm before
lifting the holder beyond 0.04 rad. Lower the holder before returning the drawer.
The command guard checks current motion and pending targets together, including
simultaneous commands. Physical objective/holder contact also limits a forced
docked lift. The modeled tip rests above the sample for access and inspection;
the engage encoder is not yet coupled to a coarse-approach or nanoscanning model.

The same review found and repaired construction issues on other instruments:

- **Nikon:** the inner stand throat and inclined nosepiece bearing housing clear
  the rear objectives during indexing. MuJoCo models contact with the solid
  stage, holder clips and front surfaces of the objectives.
- **Zeiss:** the specimen holder sits below the slide, its screws seat on the
  plate and its pivot connects to the stage. Compound contacts preserve the
  holder opening while covering its plate, retaining arm and fasteners.
- **Probe station:** the chip, chuck and clamps form a supported stack, with
  separated guide surfaces and contact coverage around the workfield.
- **Transfer station:** a front focus carriage and paired rails replace the
  oversized bridge that intersected the guide and backing mast.
- **Bonder:** the focus support fits around the optical housing; a path through
  the front of the lens aperture sees both bond pads past the tool collet and
  yoke. The tool still occludes other sightlines. Lower optical surfaces now have
  contact shapes and a force-limited focus drive.
- **Tweezers:** the standalone scene now uses the same 120 mm TDI 2A-SA
  tool and 10 × 10 × 1 mm die as the microscope workcells. Moving a handle
  slider picks up the tool at its measured pose. “Let go of tweezers”
  releases the tool and both jaw drives. The die moves through contact only.
  The [native](https://github.com/jingxuxie/sim/blob/main/validation/tdi-native.json) and [browser](https://github.com/jingxuxie/sim/blob/main/validation/tdi-browser.json)
  checks cover pickup and placement at 1 ms intervals. Dimensions, friction
  and leaf stiffness are estimates.

[Current instrument evidence](validation/alignment6/assets.json) distinguishes
geometric sweeps, measured contact-limited motion and before/after comparisons.
Dimensions and service thresholds are reconstruction estimates. These checks do
not establish clearance for every possible combination of controls or robot pose.

## Construction from laboratory references

The current revision checks construction against the supplied laboratory photos
and motion videos, including openings and moving parts that surface shading
cannot reproduce. The original laboratory photographs and videos remain private.

- **Cypher AFM:** the door-release handle folds down into a vertical pocket
  and lifts outward about its upper pivot. The blade now measures 83 mm from
  pivot to tip, leaving 18 mm below the stowed tip at the pocket entrance.
  The collision shape follows the tapered end and the pickup lip behind it.
  The pocket has recessed walls and a back pan. A cylindrical keeper enters
  bores through the cheek, liners and receiver plate. The latch interlock remains active.
- **Nikon:** the photographed left focus controls share the existing focus shafts
  and have contact shapes, rather than leaving that side of the stand bare.
- **Zeiss:** the stage has a rounded opening running front to back and an open
  support fork, preserving the specimen and objective positions.
- **Probe station:** the guide slots pass through the housing, and the side control
  cover has recessed wells and matching compound collision coverage.
- **Transfer station:** a compact scalloped vertical adjuster and separate
  cylindrical supports replace the incorrect tall micrometer assembly. Horizontal
  clamp blocks have real bores, while the raised sample-X grip datum is retained.
  Heater support balls sit on the rotary top with separate preload rods; the
  vacuum line clears the sample-Y wheel throughout the sampled service envelope.
- **Bonder:** the spool is opaque metal, the frame and polished rods have distinct
  finishes, and the silver wedge-shaped tool retains the existing simulated
  bond-tip position. The heater has a thin granular jacket, folded metal liner
  and air gap around the unchanged platen. Its surface maps are shared by the
  still renders and live model.

Choose **More rendered views → Door handle · stowed / deployed** on the AFM
to inspect the mechanism, or operate the door-release control in the live view.
[Compare the 91 and 83 mm handles](validation/bench9/door-release.jpg) at the same scale.
[Earlier reference review and measured evidence](validation/reference5/assets.json)
separate observed construction from estimated dimensions and hidden mechanisms.
The latch uses a finite-force actuator and the existing state interlock. The
concealed catch mechanism and its force response have not been reconstructed or
calibrated from the available views.

## Earlier clearance corrections

[Compare the earlier transfer-stage clearance repair](validation/clearance1/comparison/comparison.jpg).
The vertical-drive construction in that historical comparison has since been
replaced by the reference-supported assembly described above.

The earlier clearance revision corrected visible interference and the associated
contact coverage. The transfer handwheel mount, horizontal thrust pads, vertical
drive support, lift-lid bores and camera cable routing were revised.
The Nikon chip bench now omits the cables and stage loom. Its stage
clears the fixed motor blocks. The Zeiss stage clears its gearbox. Probe
micrometers have barrel graduations and contact shapes covering their grips.
The bonder's heater leads clear the work platform, and its reconstructed handle
travel fits the housing. The AFM cantilever holder now lifts away from the scanner.
The historical tweezer evidence below predates the shared TDI tool.

Transfer, Zeiss and probe objectives now contact their relevant work surfaces;
the probe head also contacts installed needle shanks and clamp heads. Excessive
focus commands therefore load the obstacle and stop instead of passing through
it. Transfer and probe fixture focus targets move at at most 5 mm/s to resolve
thin-surface contact at the 1 ms time step. This bounds actuator commands, not
physical joint positions; the original force limits and contacts determine the
motion. These fixture settings are simulation estimates, not factory calibration.

The bonder handle travel is ±35 mm X, ±15 mm Y and −21…+6 mm Z, coupled to
one-eighth as much tool travel. These are validated reconstruction limits,
not claimed manufacturer specifications. The equivalent Cartesian coupling
approximates the concealed linkage over small motions.

Checks combine detailed mesh clearances, motion endpoints and sampled sweeps,
compiled collision coverage, and measured native/browser task execution.
They do not establish collision freedom for every possible combination of
instrument controls or arbitrary robot approaches. Intended threaded fits,
bearings and functional tool/sample contact are identified separately.
[Model audit](validation/alignment6.json), [viewer audit](validation/speed7.json) and
[validation summary](validation/summary.json) identify the exact tested files.

## Visual revision 4

[Compare previous and rebuilt instruments](assets/revision4-comparison.jpg).

The earlier visual revision rebuilt all six non-Nikon instruments. Their moving
geometry, housings, fasteners, graduated controls and service connections were
reconstructed from the supplied lab references. The clearance corrections above
also update the Nikon reconstruction and refresh affected current stills.

| Instrument | Main corrections |
| --- | --- |
| Transfer station | Separate Fiber-Lite MI-150 source; ferrules and continuous guide into the microscope; physically separated XY races and hollow Z lift; 73.2 mm Newport 481-A with separate coarse lock/fine micrometer; GON40-L remote pivot and adjustment knob; distinct Mitutoyo barrel; complete camera cable |
| Probe station | Different left/right manipulator assemblies, carrier clamps, rear optical mounting enclosure, slot hardware and flexible triax leads; photographed 5×/0.14 objective used by the camera model |
| Zeiss Axioskop | Cast stand profile, prism lobes, objective carrier, reflected-light housing, specimen holder and condenser support; connected XY knob assembly with checked focus-wheel clearance |
| West·Bond 7700 | Separate head and hand lever, asymmetric tool pivots/clamp, spool support, Olympus-style microscope yoke, heated workholder and service panels |
| Cypher S AFM | Formed enclosure cheeks and console, upper opening, scanner deck and guides, recessed handle, separate releases, gasket and docking connections; corrected opening clearances |
| Tweezers | Continuous beveled spring blades, rounded laminated heel and fitted label; contact-based chip delivery into the tray |

Overview images are 3840×3200; new details are 2560×2160. The live GLBs use the same surface maps. From an instrument, choose **More rendered views** to inspect the source/fiber, rotation stage, manipulators, optics, releases or measured chip placement.

The transfer source power and dimmer affect microscope images. The dimmer represents a 10–100% relative illumination range; its zero setting is the powered minimum. The coarse ring turns with the clamp released; locking it engages the fine micrometer. Fiber and probe cables follow measured joint motion through visual deformation, without cable contact or strain simulation.

[Delivery audit](validation/alignment6.json) records model, physics, texture and final-still hashes from the alignment revision. [Browser results](validation/summary.json) link runtime checks. Dimensions not established by readable markings or manufacturer drawings, material properties and hidden mechanics remain estimates. The image model is not a calibrated optical digital twin.

## Implementation

- `physics.js` runs **MuJoCo 4.0.1 WebAssembly**, single-thread build, at a 1 ms step.
  Torque controllers, actuator limits, mocap weld slew and AFM guards implement the
  same mechanisms as the original native runtime (MuJoCo 3.3.7).
- `worker.js` keeps physics and Python computation off the page's rendering thread.
  Closing an instrument terminates its worker and releases its runtime memory.
- `python/tasks.py`, `imaging.py` and `optics.py` retain the original task and image
  implementations. Pyodide 0.28.3 supplies NumPy, SciPy and Pillow locally.
  `python/sim.py` bridges snapshots and actions to the real MuJoCo runtime.
- `assets/*/physics.xml` retains joints, equalities, inertias, sites, analytic
  contact shapes and inline convex contact meshes. Noncolliding visual meshes are omitted from this XML only;
  the detailed hierarchy and materials are in `model.glb`. Compression for
  web delivery applies to visual geometry only. It leaves the MuJoCo model
  and its contact surfaces unchanged.
- Three.js renders measured body poses with PBR materials, room lighting and shadows.
  GPU frame submission is bounded, and the preview remains visible until the first
  rendered frame completes. Static still views stop background 3D rendering.
  Full-resolution Blender renders are separate static views, labeled in the UI.
- Live uses `assets/lighting/live.bin`: six 128 × 128 HDR cube faces,
  a 32³ AgX color table and seven smaller cubes filtered offline with
  [GGX](scripts/filter_room.py). The GPU shader approximates the width
  of a brushed reflection with an isotropic lobe of equal area.
  In Studio, `scene-reflections.js`
  schedules planar scene captures and the four supported
  instruments' local objective probes. Capture materials retain the source PBR
  data and share the actual scene geometry; captured radiance replaces the relevant
  environment contribution instead of adding duplicate light. Capture work is
  bounded and staggered, without a guaranteed frame rate on an arbitrary GPU.
- Optional `progressive-renderer.js` loads a locally pinned WebGL path tracer only
  when requested. A dedicated worker builds the ray-intersection acceleration
  structure. Photo geometry is copied from the measured pose; camera changes
  reset accumulated samples, and changing instruments releases the photo scene.
- All runtime dependencies are served from this repository. No CDN, custom response
  headers, cross-origin isolation, or running service is required.

Models are photo-referenced reconstructions. Unmeasured dimensions, material
properties, optical parameters and provisional instrument identities are estimates.
The calibration image model convolves a thin intensity specimen with a scalar
circular-pupil point spread function. The Nikon chip tasks use a simpler Gaussian
blur and render a patterned die at its measured position and orientation. Neither
model can infer a specimen's unknown phase or 3D structure from one photograph.
Probe images include measured needle projections with approximate depth blur;
transfer images project two separate focal planes without modeling all glass reflections.
The Keithley reading represents a fixed test resistance. Bonding tasks test contact mechanics,
not ultrasonic welding or metallurgical bond formation.

## Browser validation

See the [current browser runs](validation/bench9/wasm), [contact audit](validation/bench9/contacts.json),
[38 recordings](validation/bench9/demos.json), [working distances](validation/bench9/working_distance.json)
and [native archive verification](validation/bench9/portable.json). The tests
cover the stated seeds and contact shapes, not arbitrary actions or all visible surfaces.

The earlier Nikon suite passed [78 native episodes](validation/nikon8/native.json)
and [30 Chromium/MuJoCo WebAssembly episodes](validation/nikon8/live.json).
Both engines ran all 13 Nikon tasks without actions to check for false positives,
and the full task on seeds 0, 1, 2, 11, 17 and 37. See also the
[optical measurements](validation/nikon8/optics.json),
[recording manifest](validation/nikon8/demos.json) and
[native download verification](validation/nikon8/portable.json).

The earlier 18-task suite was validated before the Nikon chip rebuild:
54/54 positive episodes across seeds 0, 1 and 2; 18 no-action controls with zero
false positives; 73 mechanism checks; 24 objective-contact/retraction cases
sampled every millisecond; 32 flexible-cable geometry checks;
28 compiled-contact-overlay checks; and 18 interactive-page checks covering all seven detailed models, controls and
gallery fallbacks. A complete 20-second tweezer placement was inspected at
every 1 ms step: 20,000 steps, zero unintended tool/work-surface contacts.

[Recorded results](validation/summary.json) include links by filename to the full
physics, mechanism, cable and browser reports alongside it. The native engine
also passed 54/54 episodes across seeds 0, 11 and 37, with 18 no-action controls.
These are fixture benchmark checks on estimated instrument models, not
physical-lab calibration results.
Four of the optical cases check the bonder with its existing workfield, an
explicit temporary contact probe, a moved probe and disabled optical contacts.
The temporary probe is test equipment, not part of the delivered bonder.

Rendering evidence preceding the Nikon chip rebuild includes [browser and Photo-mode checks](validation/speed7/browser/rendering.json),
[all-seven-instrument checks](validation/speed7/browser/all-models.json),
[AFM handle stow/deploy and door operation](validation/speed7/browser/afm-pocket.json), and
[AFM optical alignment and holder service](validation/speed7/browser/afm-alignment.json).
The previous live renderer was tested for
[reflection updates during camera and mechanism motion](validation/reflections3/motion.json),
[planar reflection controls](validation/reflections3/planar.json),
[objective reflection controls](validation/reflections3/objectives.json), and
[source and protected-input verification](validation/reflections3/delivery.json).
Earlier evidence remains available for [pause/cancellation behavior](validation/lighting2/lifecycle.json),
[micrometre-scale ray intersections](validation/photo1/intersection.json),
[display-transform agreement](validation/lighting2/grade_gpu.json), and
[cable physics coverage](validation/lighting2/cables.json).
The [GPU](validation/speed7/benchmark/comparison.json) and
[software](validation/speed7/benchmark/software.json) measurements also
precede the current Live and Studio modes.
Reflections do not add cable contact, tension or deformation physics.
Controlled rendering checks and matched instrument views do not establish
equality with Cycles or a frame-rate guarantee for other graphics devices.

## Develop and publish

Serve the checkout over HTTP (opening `index.html` as `file://` cannot load workers):

```sh
python3 scripts/serve.py --port 8000
```

Open `http://localhost:8000/`. There is no build or dependency installation for the
site itself. Files use relative URLs so both a repository subpath and a root work.

Run `python3 scripts/check_bundle.py` to validate the deployable bundle. Browser
validation and its recorded results are in `tests/` and `validation/`.
Pushing to `main` runs `.github/workflows/pages.yml` and updates GitHub Pages.

See [THIRD_PARTY.md](THIRD_PARTY.md) for dependency versions and licenses.
