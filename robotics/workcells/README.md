# Quantum Lab · articulated Panda tasks

[Open the robot gallery](https://jingxuxie.com/sim/?mode=robot) ·
[Task definitions](https://jingxuxie.com/sim/robotics/workcells/tasks.json) ·
[Native MuJoCo download](https://jingxuxie.com/sim/robotics/workcells/panda-lab.tar.gz) ·
[Example episodes and images](https://jingxuxie.com/sim/robotics/workcells/examples.zip)

Each cell has one instrument on a 1.80 × 1.42 m optical table, 0.90 m above
the floor. A fixed plate supports a seven-joint Franka Panda and two coupled
parallel fingers. The task starts from a prepared instrument and a nearby arm
pose. These are robot subtasks; the longer sample workflows in the instrument
gallery use bench fixtures.

| Task | Prepared state → required result |
|---|---|
| [robot.nikon.camera](https://jingxuxie.com/sim/?task=robot.nikon.camera) | Focused 5× star, eye port only → pull 12 mm to the camera stop; pass the optical exposure checks. |
| [robot.zeiss.camera](https://jingxuxie.com/sim/?task=robot.zeiss.camera) | Slide seated and focused → pull 12 mm to the camera stop; pass the 5× star exposure checks. |
| [robot.nikon.tweezers](https://jingxuxie.com/sim/?task=robot.nikon.tweezers) | Loose 2A tweezers → lift the handle 75 ± 5 mm. Grip with both fingers and hold both tips above 50 mm for 1 s. |
| [robot.transfer.register](https://jingxuxie.com/sim/?task=robot.transfer.register) | Chip held by suction → turn the X screw, move −20.83 ± 2 µm and align the arrows within 10 µm. |
| [robot.probe.measure](https://jingxuxie.com/sim/?task=robot.probe.measure) | Right probe landed → lower the left carriage 80 ± 6 µm. Both tips must contact their pads for a simulated 1 kΩ reading. |
| [robot.bonder.align](https://jingxuxie.com/sim/?task=robot.bonder.align) | Wedge raised → shift the separate ball handle 8 mm. Align within 45 µm of pad A, 40–450 µm above it. No bond is made. |
| [robot.afm.drawer](https://jingxuxie.com/sim/?task=robot.afm.drawer) | Door open, platform lowered, latch released → pull the scanner out 100 ± 2 mm. |

## Run and record

Extract the download, enter `panda-lab/`, and install `requirements.txt` in
a Python environment. In the original local `sim_env/` use `./python.sh` in
place of `python`. The download includes all collision geometry inline; the
browser loads the detailed visual meshes separately.

```sh
python -m robotics.workcells.run
python -m robotics.workcells.run robot.nikon.tweezers --seed 11
python -m robotics.workcells.run all --validate --jobs 4 --record runs --out results.json
```

Each `episode.npz` contains the observation **before** each action, the action
itself, the phase, full joint positions, and the final joint positions and time.
Replay by resetting with the same task and seed and passing each recorded
`action` to `step`. Five tasks also export a final 512 × 512 `camera.png`.
The local examples are under `sim_env/demos/robot.*/`.

## Write a robot policy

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
from robotics.workcells.sensors import RGBD

with RGBD(env) as sensor:
    frame = sensor.capture("wrist")       # also "overview", "control"
    rgb, depth = frame["rgb"], frame["depth_m"]
```

Depth is axial distance in metres, zero for no return. `K` and
`T_world_camera` map integer pixel centres and depths to the instrument frame.

## Test a different mounting position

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
measured. Seed 0 uses the nominal home pose. Other seeds perturb the seven
arm angles; they do not change the specimen or goal. The reference policy
interpolates authored joint targets; it is not a learned or vision policy.

Contacts are checked every 1 ms. At least half the requested signed motion
must occur with **both** finger pads loading the allowed surface. For mounted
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
and `PANDA_LICENSE` in the download.
