# Gripper contact benchmark

A Panda parallel gripper closes, turns the sample-X micrometer by −15°, releases
and retracts. Contact and friction transmit its motion; all instrument actuators
are removed. The wrist is a force-limited Cartesian fixture, not a full robot arm.
This benchmark runs in native MuJoCo and has no browser-live robot controller.

The current station includes a free chip, 2A tweezers, a separate glass slide
and a spring-jointed blue vacuum line. In reset, the gripper stays open for
0.5 s as the hose takes its load. Each trial records that passive shift
(about 1.1 µm) and measures screw travel from the resulting stage position.

All three contact trials passed. The maximum stage error was **0.098 µm**
for a −20.833 µm target. Peak contact penetration was 18.61 µm; peak normal
force per contact was 4.08 N. There were no unintended robot contacts and no
applied instrument force or wrench. All nine paired controls (disabled contacts,
missed grasp, no turn) failed the task and moved by less than 0.125 µm.
The [native results](validation/summary.json) and
[portable comparisons](validation/portable_verification.json) match across
all 12 trials, not just the successes.

Download [the portable benchmark](portable.tar.gz), then run:

```sh
tar -xzf portable.tar.gz
cd transfer-gripper-benchmark
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python robotics/validate_gripper.py --out validation/robotics
python robotics/view_gripper.py --autoplay
```

The desktop viewer shows
physical contact proxies and Panda meshes; A/D, S/W, F/R move the wrist, Q/E
roll, O/C open/close, Space toggles playback and Backspace resets.

Instrument inertia, friction and tube stiffness are estimates. The camera
cable and lamp fiber are visual only. The initial robot pose is above the
knob; larger rotations require regrasp planning. This validates one precision
contact task.

Panda geometry and inertials are from MuJoCo Menagerie commit
`eea4c7431b63da8278b0ff31638e0b0e941cec0e`, under [Apache 2.0](PANDA_LICENSE),
with [source fingerprints](PANDA_SOURCE.json). Wrist servos are benchmark estimates.

## Archived robot visualization (alignment6)

The [12-second video](contact_task.mp4), [still](preview.png),
[GLB](model.glb) and [recorded poses](trajectory.json) show the earlier
station, which had only visual hose bending. They illustrate the gripper
motion but do not depict the current hardware or the trials reported above.
The [video provenance](video_report.json), [gripper clearance](validation/visual_table_clearance.json),
[hose checks](validation/hose_seed_0.json), and
[earlier trial results](https://github.com/jingxuxie/sim/blob/fe08739/robotics/validation/summary.json)
belong to this archived visualization. Run the portable benchmark to record
current 50 Hz poses.
