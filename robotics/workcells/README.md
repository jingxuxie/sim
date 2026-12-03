# Quantum Lab · robot benchmark

[Floor stands](https://jingxuxie.com/sim/?mode=stand) ·
[Tabletop dual arms](https://jingxuxie.com/sim/?mode=dual) ·
[Single arm](https://jingxuxie.com/sim/?mode=robot) ·
[Python download](https://jingxuxie.com/sim/robotics/workcells/panda-lab.tar.gz?v=tracking1) ·
[Dual recordings](https://jingxuxie.com/sim/robotics/workcells/dual-examples.zip) ·
[Single recordings](https://jingxuxie.com/sim/robotics/workcells/examples.zip)

On prepared tabletop tasks, **Run robot** executes reference joint commands.
On any setup, **Start manual** lets
you select an arm, jog in lab coordinates, rotate in tool coordinates or
command joints. Both arms continue to hold their targets when you switch.
Open **Camera · Free orbit** under the model. Choose **Left wrist** or
**Right wrist** to look through a lens, or **Left wrist mount** or
**Right wrist mount** to orbit the housing as it moves. On single-arm benches
these are **Wrist camera** and **Wrist mount**. On a YAM-7 Duo, choose
[Above shoulders](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.access&view=overhead)
for the view across the bench or
[Shoulder camera mount](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.access&view=overhead_mount)
to inspect the short mast. On the other arms, choose **Overhead** for
a view down onto the whole workcell or **Overhead mount** to inspect the
fixed camera above it. The URL saves your choice.
**Contact shapes** shows the geometry used by the solver.
The Python interface also lets agents choose where to bolt down the arms.

## Dual arms outside the table

[Floor stands](https://jingxuxie.com/sim/?mode=stand) opens ten setups
in live physics. Select the arms, workbench and task in the panel.
The first six open facing the robot. Select **Mast camera** to look down
from between its shoulders.
**Full setup** shows the floor anchors; **Chip & edge** centers the view
on the die. Expand **Measurements** to see the tip spacing, overhang and
grip type. Cypher AFM trials allow all contacts up to 35 N. On other
instruments, uncheck **Untimed manual practice** and start again for a timed
trial. These setups have no autoplay policy.

| Profile | Live setup | Mount |
|---|---|---|
| `bridge-rm75` | [RealMan RM75-B · Sharpa Wave](https://jingxuxie.com/sim/?task=stand.bridge-rm75.bench.pick) | Shared crossbar |
| `bridge-sharpa` | [Franka Panda · Sharpa Wave](https://jingxuxie.com/sim/?task=stand.bridge-sharpa.bench.pick) | Shared crossbar |
| `bridge-wuji` | [Franka Panda · Wuji](https://jingxuxie.com/sim/?task=stand.bridge-wuji.bench.pick) | Shared crossbar |
| `bridge-panda` | [Franka Panda · parallel grippers](https://jingxuxie.com/sim/?task=stand.bridge-panda.bench.pick) | Shared crossbar |
| `bridge-ur5e` | [UR5e · Panda grippers](https://jingxuxie.com/sim/?task=stand.bridge-ur5e.bench.pick) | Shared crossbar |
| `bridge-yam` | [YAM (6-axis) · Linear 4310](https://jingxuxie.com/sim/?task=stand.bridge-yam.bench.pick) | Shared crossbar |
| `yam7` | [YAM-7 Duo · two Linear 4310 grippers](https://jingxuxie.com/sim/?task=stand.yam7.nikon.pick) | Shared chest |
| `yam7-wuji` | [YAM-7 Duo · two Wuji hands](https://jingxuxie.com/sim/?task=stand.yam7-wuji.nikon.pick) | Shared chest |
| `yam7-sharpa` | [YAM-7 Duo · two Sharpa Wave hands](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.nikon.pick) | Shared chest |
| `panda` | [Two Pandas · parallel grippers](https://jingxuxie.com/sim/?task=stand.panda.nikon.pick) | Two separate posts |

Each profile offers **Open bench** (`bench.pick`) and the same 43 tasks
across six instruments. On the open bench the microscope and its collisions
are absent. Lift the chip more than 12 mm with the tweezers and hold a valid
grip for 0.30 s. Prefix a task ID with `stand.<profile>.` in a URL or Python:

```python
from robotics.workcells.dual import DualCell
from robotics.workcells.floor import presets

mounts = presets("bench", "rm75", "bridge")
for mount in mounts.values():  # move the shared support 20 mm farther from the bench
    mount["y"] -= .020
env = DualCell("stand.bridge-rm75.bench.pick", seed=11, mounts=mounts)
obs, reward, terminated, truncated, info = env.step({})  # hold both arms
```

For other pairs on separate posts, start with an instrument ID and specify
the hardware explicitly:

```python
pair = ("ur5e", "panda")
env = DualCell("nikon.pick", robots={"left": pair, "right": pair},
               mounts=presets("nikon", pair[0]))
```

The same seed-zero setup also initializes with `("yam", "yam")` (6-axis),
`("panda", "wuji")` and `("panda", "sharpa")`. These independent-post
variants are Python-only. Other tasks or starting postures may need
different mounting points.

The compact worktop is 1.20 × 0.80 m, 0.90 m high. The
[LingBot-Touch](https://technology.robbyant.com/lingbot-touch) style
stand has one floor anchor, a crossbar with 45° outward-tilted base
axes 670 mm apart and a central camera aimed down at 62°. The flanges
are 190 mm behind the front edge. They sit 1.151 m above the floor on
the open bench to make the tools easier to reach and 1.331 m at the
instruments for clearance. The reference photo guided the stand geometry.
We chose the [RM75-B](https://github.com/RealManRobot/rm_models/tree/cff49bb40f5ed0728505c03bff0e521a0dc21acd/RM75/urdf/RM75-B)
for visual similarity; the pictured arm has not been identified. Its
wrist cable follows the hand. Both that loop and the mast cable have
rigid contact surfaces and do not bend.

Default YAM-7
shoulders are 1.30 m above the floor, 270 mm back from the table.
Independent Panda bases are 0.92 m above the floor, 160 mm back. The bench,
posts, baseplates and arms have contact geometry. The posts are fixed.
The mirrored 7-axis arms follow [I2RT's model](https://github.com/i2rt-robotics/i2rt/tree/efd1e43186abfc5a9659d8d50823dbc900198447).
The chest and posts are estimates from [YAM-7 photos](https://i2rt.com/products/yam-7).
Hand adapters, missing wrist inertia and custom wrist camera mounts are modeled
estimates. The drives use ideal bias compensation. This setup is inspired by
LingBot-Touch; the hand combinations are simulations, not verified hardware kits.

On all three YAM-7 setups, each upper arm has separate collision surfaces
for the wide shoulder joint, tapered neck and narrow shaft. The cuts
follow the CAD cross-sections so the shoulder can rotate close to the
base without contact in the empty space beside the shaft.

On both Sharpa hands the proximal and middle links of the four non-thumb
fingers use convex hulls of their CAD surfaces. Previous capsule fits could
report little–ring finger contact while the shells were still several
millimetres apart. Run `python -m robotics.workcells.embodiments.check_sharpa`
to test clearance and contact on both hands. The hulls can still fill concavities.

In Cypher robot workcells the folding handle sits in a 16 × 112 mm recess.
Separate convex surfaces follow the rounded cheek and pocket ends, leaving
the shaft bore open. **Contact shapes** shows these same surfaces.
The pocket is narrower than many parts of the hand.

See the [native resets](https://jingxuxie.com/sim/robotics/workcells/validation/stand-native.json),
[browser resets](https://jingxuxie.com/sim/robotics/workcells/validation/stand-browser.json)
and [chip contact checks](https://jingxuxie.com/sim/robotics/workcells/validation/edge-pinch.json).
Recheck the native starting configurations with
`python -m robotics.workcells.check_stands --jobs 4`. The
[crossbar approach check](https://jingxuxie.com/sim/robotics/workcells/validation/bridge-reach.json)
moves both arms above the open-bench chip and the tweezer handle, simultaneously,
at seed 0. Run `python -m robotics.workcells.embodiments.check_bridge`.
The check stops at z = 26 mm; it does not grasp the tool. In the full CAD
workspace, add `--visual` to test sight lines from the mast to the chip
and shaft, and from the wrists to the fingertips at reset. The report also
lists tabletop targets outside a wrist's view. The [position sweep](https://jingxuxie.com/sim/robotics/workcells/validation/bridge-grid.json)
samples pairs of targets across the chip and handle reset areas, holding
their yaw fixed. It checks 11 postures along each approach without simulating
motion. Reproduce it with `python -m robotics.workcells.embodiments.check_bridge_grid`.
The separate
[Nikon reach check](https://jingxuxie.com/sim/robotics/workcells/validation/yam7-reach.json)
tests right-arm approaches to the chip, edge, stage and shutter with all three
YAM-7 hand types; run `python -m robotics.workcells.embodiments.check_yam7`.
Add `--controls` to check [five other approaches](https://jingxuxie.com/sim/robotics/workcells/validation/yam7-controls.json)
with the Linear gripper. These stop short of the controls. A collision-free
start does not guarantee every control is reachable throughout the task.

## Tasks that require both arms

| Goal | Open a live configuration | Watch |
|---|---|---|
| Grip both Z micrometers simultaneously for at least 0.15 s. Turn both until the probes land on pads A and B. Withdraw with a stable 1 kΩ reading. | [Two Pandas](https://jingxuxie.com/sim/?task=dual.probe.both) · [Two UR5e arms with Panda grippers](https://jingxuxie.com/sim/?task=dual.probe.ur5e) · [Two YAM arms with Linear 4310 grippers](https://jingxuxie.com/sim/?task=dual.probe.yam) | [Panda video](https://jingxuxie.com/sim/robotics/workcells/dual.probe.both.mp4) |
| Press the Nikon shutter 3 mm with the left hand and pull the light selector 12 mm with the right gripper. Withdraw both at least 40 mm and pass the focused 5× star exposure checks. | Two Panda arms: [parallel grippers](https://jingxuxie.com/sim/?task=dual.nikon.illuminate) · [Wuji left hand](https://jingxuxie.com/sim/?task=dex.nikon.wuji) · [Sharpa Wave left hand](https://jingxuxie.com/sim/?task=dex.nikon.sharpa) | [Panda video](https://jingxuxie.com/sim/robotics/workcells/dual.nikon.illuminate.mp4) |

The probe screws and Nikon selector require contact on both sides of the
grip. One pad may press the shutter. The dexterous references use the
index finger, but any approved fingertip may press it. The shutter detent
can complete the last part of the stroke. The references start near the
controls and execute authored trajectories; these are neither learned policies
nor demonstrations of the full experiment.

## Run a dual-arm agent

Extract the Python download, enter `panda-lab/` and run
`python -m pip install -r requirements.txt`. In the original local
`sim_env/`, use `./python.sh` instead of `python`.

```sh
python -m robotics.workcells.evaluate                        # reference IDs
python -m robotics.workcells.evaluate dex.nikon.wuji --seed 11
python -m robotics.workcells.evaluate all --validate --jobs 4 --record runs --out results.json
python -m robotics.workcells.evaluate --challenges           # 43 instrument tasks for your policy
python -m robotics.workcells.placement_demo --out placement.json
```

```python
from robotics.workcells.dual import DualCell
from robotics.workcells.sensors import RGBD

env = DualCell("dual.probe.yam", seed=11)
obs = env.observe()
with RGBD(env) as sensors:
    while not env.done:
        obs["rgbd"] = sensors.capture_all()
        action = env.baseline()  # replace with policy(obs)
        obs, reward, terminated, truncated, info = env.step(action)
print(env.success, env.failure, env.metrics)
```

An action is a dictionary of absolute targets at 50 Hz:
`{"left": left_vector, "right": right_vector}`. Omit a side to hold its
last target. Each side's observation contains joint positions and velocities,
tool position and orientation, and two normal loads in newtons. On a dexterous
hand the loads group thumb vs other fingers. They are not tactile images.
Use `env.arms["left"].names`, `.limits` and `.n` to inspect joint names,
physical ranges and action size. Keep the model, `info` and recordings
outside the policy: they include ground truth.

| Arm and hand | Entries per action vector |
|---|---|
| `("panda","panda")` | 7 angles (rad) + one jaw half-opening (m) |
| `("ur5e","panda")` or `("yam","yam")` | 6 angles + one jaw half-opening |
| `("panda","wuji")` | 7 arm + 20 finger angles |
| `("panda","sharpa")` or `("rm75","sharpa")` | 7 arm + 22 finger angles |
| `("yam7","yam")` | 7 angles + one jaw half-opening (up to 47.5 mm) |
| `("yam7","wuji")` or `("yam7","sharpa")` | 7 arm + 20 or 22 finger angles, respectively |

### Joint tracking

The viewer and Python runtime use position servos. The proportional (P)
term drives each joint toward its commanded position; the derivative (D)
term opposes its measured velocity. The output is torque for a hinge or
force for a sliding jaw. Speed limits apply to the **commanded position**:
the actual joint can lag, stop against an object or overshoot.

In instrument workflows, including all six Cypher tasks, arm joints move
toward each new target together. Fingers can move independently. Two
successive filters smooth acceleration and braking. The table gives the
time constant of **each** filter; these are simulator settings.

| Arm, hand or gripper | Time constant | Source of the underlying servo gains |
|---|---:|---|
| YAM-7 | 160 ms | I2RT SDK: [left](https://github.com/i2rt-robotics/i2rt/blob/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robots/config/yam_7dof_left_v1.yml), [right](https://github.com/i2rt-robotics/i2rt/blob/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robots/config/yam_7dof_right_v1.yml) |
| YAM, six-axis | 120 ms | [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/blob/79a68d43c43bf2a2b281495be4c0fe7759506db2/i2rt_yam/yam_linear_4310.xml#L251); joint 4 uses Kp 40 vs. 10 in [I2RT's SDK](https://github.com/i2rt-robotics/i2rt/blob/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robots/config/yam_v1.yml#L11) |
| Franka Panda and UR5e | 25 ms | MuJoCo Menagerie: [Panda](https://github.com/google-deepmind/mujoco_menagerie/blob/eea4c7431b63da8278b0ff31638e0b0e941cec0e/franka_emika_panda/panda.xml#L264), [UR5e](https://github.com/google-deepmind/mujoco_menagerie/blob/79a68d43c43bf2a2b281495be4c0fe7759506db2/universal_robots_ur5e/ur5e.xml#L10) |
| RM75-B | 65 ms | Lab estimates; [manufacturer URDF](https://github.com/RealManRobot/rm_models/blob/cff49bb40f5ed0728505c03bff0e521a0dc21acd/RM75/urdf/RM75-B/urdf/RM75-B.urdf) specifies effort limits |
| Sharpa Wave | 25 ms | [Sharpa's model](https://github.com/sharpa-robotics/sharpa-urdf-usd-xml/blob/6eea427eb24189519f32b9f21674cd534d3f973c/wave_01/right_sharpa_wave/right_sharpa_wave.xml#L197): per-joint stiffness and damping ratio 0.9. Menagerie's rotor inertias change the effective damping. |
| Wuji | 60 ms | [Manufacturer's MuJoCo model](https://github.com/wuji-technology/wuji-hand-description/blob/bbc2f64eec834aae616eacc2db1f69016f860c2d/mjcf/right.xml#L168): per-joint stiffness and damping |
| Panda and Linear 4310 jaws | 12 ms | Panda: lab settings. Linear 4310: [Menagerie jaw servo](https://github.com/google-deepmind/mujoco_menagerie/blob/79a68d43c43bf2a2b281495be4c0fe7759506db2/i2rt_yam/yam_linear_4310.xml#L38). [I2RT's motor gains](https://github.com/i2rt-robotics/i2rt/blob/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robots/config/linear_4310.yml#L47) use different units. |

To keep joints with dry friction from stopping short, the controller adds
up to the modeled friction force or torque in free motion. The correction
is `19 × Kp × position error`, capped at that joint's dry friction. It
does not accumulate. A loaded contact on either arm or hand suspends the
correction on that side. After 50 ms clear, it returns gradually over
50 ms. Compensation acts separately from the bounded position input;
the model's effort limit still applies to the total. The model PD gains
and friction values are unchanged. This is a simulation controller, not
a replica of an arm or hand's firmware.

**Measured in free motion** from the Cypher starting pose, before and after
this update. A peak is the farthest travel in the commanded direction;
end readings are at 2 s. Jaw distances are per finger.

| Move | Reading | Before | After |
|---|---|---:|---:|
| Sharpa index knuckle, 10° | End angle | 9.114° | 9.958° |
| Wuji index knuckle, 10° | Peak angle | 10.616° | 10.0004° |
| Panda jaw, 5 mm | Peak overshoot | 0.0066 mm | <0.001 mm |
| Linear 4310 jaw, 5 mm | Short of target at end | 0.100 mm | 0.004 mm |
| Six-axis YAM, 10 mm up | End travel | 10.42 mm | 9.975 mm |
| Six-axis YAM, 50 mm sideways reversal | Peak overshoot | 9.67 mm | <0.001 mm |
| RM75-B, 50 mm sideways reversal | Peak overshoot | 1.16 mm | 0.056 mm |

Other poses, payloads and contacts can give different results. See also
the [earlier YAM-7 response plot](https://jingxuxie.com/sim/validation/bench9/yam7-response.png):
coordinating the arm and smoothing its speed reduced peak travel on a
10 mm upward jog from 14.32 to 10.03 mm. Run
`python -m robotics.workcells.check_tracking` for multi-finger motion
and a blocked fingertip, or use the [browser solver checks](https://github.com/jingxuxie/sim/blob/main/tests/tracking.mjs)
to measure travel on both sides of each stand.

Scored tabletop tasks with recorded joint sequences retain their original
controller so the reference runs remain reproducible. Choose **Untimed
manual practice** in the viewer to try the new controller on those setups.
Python also uses the new controller when you supply a different robot pair.

### Cameras

RGB-D requires OpenGL; set `MUJOCO_GL=egl` before launching on headless
Linux with EGL. `capture_all()` returns synchronized `overhead`,
`left_wrist` and `right_wrist` frames, plus `head` on the crossbar.
Each includes RGB, depth in metres, intrinsics and the camera-to-world
transform. All wrists, overhead and mast cameras model the
[RealSense D415](https://www.realsenseai.com/products/d415-family/).
The 99 × 23 × 20 mm housing, 72 g before its bracket, has a 55 mm stereo
baseline. Each wrist mount moves with the hand and can collide. On YAM
Linear grippers the D415 replaces the stock D405.

In the viewer, select a camera, then **RGB**, [**2D depth**](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.place&view=overhead&output=depth),
or [**3D cloud**](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.place&view=overhead&output=cloud).
Hover for metres, drag to orbit the cloud and save PNG, float32 NPY, or
colored PLY. PLY uses world XYZ in metres (+Z up) and embeds the calibration.
`lab.captureRGBD()` returns a single 960 × 540 frame with packed RGB bytes
and float32 `depth_m` in top-to-bottom row order, `K`, `T_world_camera`,
`time_s`, `view`, `width`, `height` and `ideal`.

This is a geometric sensor approximation. The RGB pinhole has an estimated
42.5° vertical field at 16:9. Depth is aligned to RGB, measured along the
optical axis. We retain 0.45–10 m within both nominal 65° × 40° IR fields.
A value of zero (black) means no return. An entire wrist frame may lack
depth near a control. The model does not simulate disparity estimation,
stereo occlusions, glass transmission, noise or factory calibration.
**Ideal depth** (`ideal=True` in Python) bypasses the range and coverage
limits for inspection. Do not use it, `overview` or `control` for
sensor-only evaluations.

On the YAM-7 Duo the `overhead` lens sits on a mast between the
shoulders, 407 mm above their axes and 59 mm forward. It looks down 57.5°
from horizontal. The housing,
bracket and cable are fixed to the collidable chest. Native camera renders
use fixed room lights and share the same camera pose as the browser.

On other robots, the `overhead` camera sits 2.10 m above the worktop, centered over
the table and any floor stands. Its housing and short ceiling bracket form
a fixed, collidable body named `overhead_mount`. The image looks down the
world Z axis with +X to the right and +Y up. Native resolutions with a
different aspect ratio crop the 16:9 field, retaining square pixels.

The browser uses detailed visual geometry. For detailed native rendering use
`visual=True` in the original workspace; the small Python download renders
only the collision shapes. `env.camera()` gives a separate synthetic
microscope image where available. The setup draws on
[LingBot-Touch](https://technology.robbyant.com/lingbot-touch); it does
not reproduce their tactile encoder or hardware calibration.

## Choose fixed bases before a trial

```python
from robotics.workcells.evaluate import evaluate
from robotics.workcells.placement_demo import TASK, placement, plan

seed = 0
policy = plan(placement(TASK, seed), seed)
report = evaluate(TASK, policy, seed=seed, placement=placement)
print(report["mounts"], report["success"])
```

Replace `placement(task_id, seed)` with your agent. For example, the
following puts the left arm on a 40 mm pedestal and the right on the table:

```python
from math import pi

def placement(task_id, seed):
    return {"mounts": {
        "left": dict(surface="pedestal", x=-.200, y=-.58, yaw=pi/2+.02, height=.040),
        "right": dict(surface="table", x=.205, y=-.58, yaw=pi/2-.03)
    }}
```

The large tabletop spans x = [−0.90, 0.90], y = [−0.93, 0.49] m; z points up.
Its surface is at z = −0.001 m in instrument coordinates, 0.90 m above the floor.
Yaw is in radians around z. Each black mounting plate follows the footprint
of the arm's bottom housing. Dimensions below are in the **arm's local
frame**, before any shoulder tilt. The rectangular plates are 20 mm thick;
the inclined seats underneath them are inset 1 mm on each side.

| Arm | Plate footprint | Center relative to arm axis |
|---|---|---|
| UR5e | 156 × 156 mm | Centered |
| RealMan RM75-B | 114 × 114 mm | Centered |
| Franka Panda, all hands | 232 × 194 mm | 40 mm toward local −X, beneath the extended housing |
| YAM (6-axis) | 76 × 206 mm | Centered, bolts through the foot |
| YAM-7 Duo | 114 mm diameter | Concentric side adapter |

The [mount close-ups](https://jingxuxie.com/sim/robotics/workcells/validation/fitted-arm-plates.jpg)
show the four rectangular adapters at the same scale. These adapter sizes
are estimates from the robot CAD, not factory specifications.
On the tabletop a pedestal adds up to 250 mm of height. For
`surface="floor"`, height is the mounting height above the
floor (0.25–1.60 m). Use `floor.presets(asset, arm)` for starting values.
Two floor mounts default to the compact table; its front edge is
`floor.FRONT[asset]`. Independent posts can move separately. For a
crossbar use `floor.presets(asset, arm, "bridge")` and keep
`support="bridge"` on both mounts. With either shared support, translate
or rotate the pair as a unit. Use the same height and yaw on both sides,
keeping the base centers 670 mm apart on the crossbar or 140 mm apart on
the YAM-7 chest. The bases remain fixed for the episode.
You may also supply `home` (action vectors by side) and, on tasks without
prescribed hardware, `robots` (pairs from the table above, by side).
Invalid setups, overhanging plates and initial collisions return
`failure="invalid_placement"` without retries. Reachability is up to the policy.

`evaluate(task, policy, placement=..., rgbd=True, microscope=True)` adds
`obs["rgbd"]` and `obs["image"]` where requested. Omit `microscope=True`
for AFM and the open bench. Compare fixed-base and agent-selected scores separately. The
placement demo solves inverse kinematics using **known** original tool
paths and calibration; blindly replaying the same joint commands misses
both relocated knobs. No automatic replanning occurs inside `evaluate`.

## Longer instrument challenges

Supply an agent to `evaluate("nikon.star_pair", policy, ...)` or instantiate
`DualCell("transfer.full")`. Other full IDs are `zeiss.star_pair`,
`afm.full`, `probe.full` and `bonder.full`. Each uses the instrument's
seeded initial state and grader. The 38 sample workflows and five earlier
Nikon exercises are available in Python. We checked initialization and
stepping across all 43. **There is no end-to-end robot reference for the
six full experiments.** The instrument gallery runs the original fixture
demonstrations.

Under the original grading rules, the robot time limit is 20 times the fixture limit to allow repeated grasps
on fine screws. Instrument dwell times, optical tolerances and speed limits
stay in simulated seconds. Bench drives and tool welds are disabled. Only
listed controls, the slide and tool handle may be touched by robot pads.
The full Nikon and Zeiss workflows accept `{"capture": True}` to
submit an exposure; `nikon.image_focus` accepts `{"finish": True}`.
Reading a frame does not submit it.

### Cypher AFM: force limit and tactile readings

The six Cypher tasks on [all floor stands](https://jingxuxie.com/sim/?task=stand.yam7-sharpa.afm.access)
allow the robot to contact any surface. On each physics step, sum the
compressive normal forces separately on each rigid robot part. The attempt
stops on the first reading **above 35 N**. Touching the door recess,
self-contact, penetration, touching the chip face and dropping the chip
do not independently stop a trial. Task goals still require the appropriate
sequence, two-tip pickup where applicable, and 0.30 s in the final state.
There is no simulated time limit. Use **Reset** to retry.

To select these rules in Python, use `force_only=True`. Omitting the
flag retains the previous grader for reproducing earlier work.

```python
from robotics.workcells.dual import DualCell

cell = DualCell("afm.access", profile="yam7-sharpa", seed=0, force_only=True)
cell.tactile.begin_move()  # clear command peaks; episode peaks persist
obs, reward, done, truncated, info = cell.step({})  # hold position for 20 ms
touch = obs["right"]["tactile"]
print(touch["normal_N"], touch["peak_N"], touch["peak_part"], touch["pads"])
```

Share `obs` with a policy; keep `info` and other grader data private.
Call `begin_move()` once per action, even if the action spans several steps.
On overload, send the last readings and the reason, then call
`cell.reset(seed)` and resume the same policy within its original wall-time budget.
Record first-attempt and eventual success separately.

The Python download is synchronous: physics advances when you call
`cell.step()`. The lab's separate AFM evaluation runner advances physics
at 1× wall-clock speed in its own process, including while the agent
thinks, runs code or requests images. The robot holds its last joint
targets between commands. Agents may compute targets however they choose
using the permitted observations; instrument state and grading data stay
in the simulator. This runner is separate from the public viewer and
Python download. Compare continuous and synchronous runs separately.

Sharpa and Wuji also report normal load, peak, net force, shear and the
load-weighted contact center for each loaded pad. Vectors use pad-local
axes; `R_hand` maps them into the hand frame. An omitted pad had no load
during the command. Readings are ideal simulated sensors, not hardware
pressure maps. Run `python -m robotics.workcells.check_tactile` and
`python -m robotics.workcells.check_afm_force` to check both hand models.

### Gripping the 10 × 10 × 1 mm chip

The passive 2A tweezer tip sites rest **7.31 mm** apart. For a lateral
grip, spread them beyond 10.5 mm, straddle the two sides, then close.
For a vertical grip, push the chip outward with a tip while the table still
supports it. The grader requires at least 0.25 mm of outward travel near
the edge, 0.5–4 mm overhang and the center at least 0.5 mm inboard.
Roll the tool onto its side and pinch the exposed strip from above and
below. Only precision tips may touch the top within 1.5 mm of that edge.
The protected center and the drop check stop trials under the original rules. These distances
are benchmark tolerances. Both tips must bear load; the chip is free.

The central spring is approximated by two damped hinges. In handling
workcells the inner joint surfaces have 24 µm extra clearance so the tips
can close onto a 1 mm edge. Chip handling itself uses only contact forces.
The earlier recording with 15.4 mm rest spacing is retired. The vertical
pickup verification moves the handle with a fixture and squeezes the
passive blades; it is not a robot policy or an agent success rate.
Run `python -m robotics.workcells.check_pinch --out grip.json` to
reproduce the pickup, protected-face and drop checks.

## Prepared tasks with one active arm

Each task below has a two-Panda version: replace `robot.` with `dual.`.
Both arms are physical and controllable, but the reference uses just one.

| Task | Prepared state → required result |
|---|---|
| [robot.nikon.camera](https://jingxuxie.com/sim/?task=robot.nikon.camera) | Focused 5× star, eye port only → pull 12 mm to the camera stop; pass the optical exposure checks. |
| [robot.zeiss.camera](https://jingxuxie.com/sim/?task=robot.zeiss.camera) | Slide seated and focused → pull 12 mm to the camera stop; pass the 5× star exposure checks. |
| [robot.nikon.tweezers](https://jingxuxie.com/sim/?task=robot.nikon.tweezers) | Loose 2A tweezers → lift the handle 75 ± 5 mm. Grip with both fingers and hold both tips above 50 mm for 1 s. |
| [robot.transfer.register](https://jingxuxie.com/sim/?task=robot.transfer.register) | Chip held by suction → turn the X screw, move −20.83 ± 2 µm and align the arrows within 10 µm. |
| [robot.probe.measure](https://jingxuxie.com/sim/?task=robot.probe.measure) | Right probe landed → lower the left carriage 80 ± 6 µm. Both tips must contact their pads for a simulated 1 kΩ reading. |
| [robot.bonder.align](https://jingxuxie.com/sim/?task=robot.bonder.align) | Wedge raised → shift the separate ball handle 8 mm. Align within 45 µm of pad A, 40–450 µm above it. No bond is made. |
| [robot.afm.drawer](https://jingxuxie.com/sim/?task=robot.afm.drawer) | Door open, platform lowered, latch released → pull the scanner out 100 ± 2 mm. |

## Run and record a single arm

```sh
python -m robotics.workcells.run
python -m robotics.workcells.run robot.nikon.tweezers --seed 11
python -m robotics.workcells.run all --validate --jobs 4 --record runs --out results.json
```

Each `episode.npz` contains the observation **before** each action, the action
itself, the phase, full joint positions, and the final joint positions and time.
Replay by resetting with the same task and seed and passing each recorded
`action` to `step`. Five tasks also export a final 512 × 512 `camera.png`.
The local examples are under `sim_env/demos/robot.*/`. Dual recordings
are in `demos/dual.*/` and `demos/dex.*/`. They use `left_action` and
`right_action` and store both observations, full poses and camera trigger,
without per-step RGB-D video. Use the same hardware, mounts, home and seed
for replay. Store the JSON report next to custom recordings.

## Write a single-arm policy

```python
from robotics.workcells.runtime import Cell

env = Cell("robot.probe.measure", seed=11)
obs = env.observe()                       # env.reset(seed=37) for another trial
while not env.done:
    action = env.baseline()               # replace with policy(obs)
    obs, reward, terminated, truncated, info = env.step(action)
print(info, env.audit)
rgb = env.camera()                        # optional optical observation
```

At 50 Hz, send seven absolute joint angles in radians and **one half-opening
in metres** (0 to 0.040 per finger). Limits clip the target; setpoints move
at up to 1 rad/s and 60 mm/s per finger. Bias compensation and bounded
position servos drive the links. There is no direct wrist drive, sample weld
or fixture action. Instrument mechanisms retain their detents, interlocks,
springs, suction and Nikon focus drive.

`q` and `v` have nine entries: the seven arm joints and both fingers.
`tcp` and `tcp_matrix` give the fingertip midpoint and orientation in world
coordinates (Z up). `finger_normal_N` contains left and right pad loads.
`control_delta` is privileged instrument feedback in metres. For a sensor-only
policy omit that field and keep `info`, `full_qpos` and the MuJoCo model/data
out of the policy. The reward is 1 at success, 0 otherwise. A fault terminates
the trial; reaching the time limit truncates it.

For an RGB-D policy, keep a renderer open across the episode. Set
`MUJOCO_GL=egl` before launching Python on headless Linux with EGL support.
Use `Cell(task, visual=True)` for detailed meshes **in the original workspace**.
The portable download renders its collision geometry; `frame["geometry"]`
labels the source. These MuJoCo views are separate from the microscope image.

```python
from robotics.workcells.sensors import RGBD, point_cloud

with RGBD(env) as sensor:
    frame = sensor.capture("wrist")       # also "overhead", "overview", "control"
    rgb, depth = frame["rgb"], frame["depth_m"]
    xyz_m, colors = point_cloud(frame)    # N×3 world XYZ and RGB, valid pixels only
```

Depth is axial distance in metres, zero for no return. `K` and
`T_world_camera` map integer pixel centres and depths to the instrument frame.

## Sample a different single-arm mounting position

```sh
python -m robotics.workcells.variant all --seeds 0 7 11 --jobs 4 --out mounts.json
```

For your own policy, call `make_cell(task, seed)` from
`robotics.workcells.variant`. Build a new cell for each mount. The displacement
is sampled in a 20 mm disk with yaw up to ±5°. If the plate would overhang
or the robot starts in contact, the offset is halved before either policy is
run. The report records the actual mount and fraction. A failed rollout
never triggers resampling. `mode="informed"` re-solves the original tool
poses using the known base calibration, while `mode="replay"` uses the
original joint targets. Both start at the same joint angles and relocated
base. On the three comparison seeds, nominal and informed each passed 21/21,
and replay passed 0/21. The informed reference has privileged calibration.

## Scoring and scope

Only reset places objects. The model settles for 0.5 s before travel is
measured. For the prepared short tasks, seed 0 uses the nominal home pose.
Other seeds perturb the arm angles, not the fingers or specimen. The reference policy
interpolates authored joint targets; it is not a learned or vision policy.

Contacts are checked every 1 ms. At least half the requested signed motion
must occur while loading the allowed surface (both pads for pinches). For mounted
controls, release, move the fingertip midpoint 40–55 mm from the last contact
and meet the travel and instrument criteria for 15 consecutive 20 ms samples.
For tweezers, keep gripping for 50 samples. Excess force or penetration,
unintended robot contact, chip contamination, instrument faults or solver
warnings prevent credit. Per-task limits are in `robotics/workcells/specs/`.
Validation repeats each trial without robot contact and checks passive drift
with an idle arm.

These are simulated forces and tolerances. Control friction, optics and
process readouts are estimates. The robot assemblies add holding friction
to the Zeiss focus screw and transfer tilt screw, and refine the Cypher
handle and console collision shapes. The blue transfer hose is physical;
other cables and the bond wire are visual. Robot links use convex collision
surfaces, fingers use pads, and instrument collision geometry approximates
the visual meshes. The table socket pattern is a texture over a solid top.
The Panda model is derived from MuJoCo Menagerie; see `PANDA_SOURCE.json`
and `PANDA_LICENSE` in the download. Additional hardware sources and
licenses are under `robotics/workcells/embodiments/` in the download.

## Scale, collision surfaces and suction

The Panda housing spans 205 mm; the jaws open 80 mm. At reset in the
single-arm transfer task the arm and instrument tops are 690 and 658 mm
above the bench, respectively. On the Nikon camera task they are 730 and
504 mm. Heights depend on arm pose. Instrument dimensions are estimates
from photos. [Scale and surface checks](https://jingxuxie.com/sim/robotics/workcells/validation/surfaces.json)
compare source and display meshes and check actual contact on selected parts.

The six instrument models include 492 supplemental collision shapes.
Eyecups retain open bores; the transfer camera and eyepieces move with the
optical head. For a custom robot include bit 64 in its collision affinity
(`conaffinity="127"` here). The extra shells block the robots without
creating unintended instrument self-contact. Decorative details and
most cables remain visual only.

On the transfer chuck a flat chip must cover the port to seal it.
An assumed 35 kPa pressure difference across a 1.64 mm port produces
about 74 mN of downward load. Bed friction then resists lateral sliding.
The valve alone cannot pin an uncovered chip. Vent before pickup: breaking
an established seal with the valve still on fails the dual trial with
`unvented_seal_loss`. Reproduce the [external load tests](https://jingxuxie.com/sim/robotics/workcells/validation/vacuum.json)
with `python -m robotics.workcells.check_vacuum --out vacuum.json`.
