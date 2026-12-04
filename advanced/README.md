# Advanced instrument tasks

[Open the gallery](https://jingxuxie.com/sim/advanced/) · [All task definitions](tasks.json) · [Sources and credits](SOURCES.md)

Choose an instrument and a control mode. Drag to orbit, select a close-up, or choose **Follow task steps**. Click a moving part to find its control.

- **Instrument controls**: operate the parts yourself or use **Play task** to replay a sequence of control inputs in live MuJoCo.
- **Dual Panda**: operate two parallel grippers on floor stands. Manual parts move only by contact. Use the camera menu for the two wrist views and overhead view.
- **Gripper contact test**: [try the Bluefors carrier](https://jingxuxie.com/sim/advanced/?scene=ldsl&mode=grasp). Press **Play motion**. Then choose **Keep jaws clear** and play the same motion again. Only robot commands are replayed. Compare the measured travel. Each instrument has one test, starting with the fingers already near the part.

| Configuration | Tasks |
|---|---|
| [Bluefors LD450sl](https://jingxuxie.com/sim/advanced/?scene=ldsl) | Expose or install a QCage.24 carrier and its shields; reseat a side wiring module |
| [Rutgers modular STM](https://jingxuxie.com/sim/advanced/?scene=rutgers) | Dock a desktop head; exchange a braced tip; deliver a head using the radial arm |
| [PPMS DynaCool 9 T](https://jingxuxie.com/sim/advanced/?scene=dynacool) | Open the KF-40 sample port; index and seat a puck; run a full mechanical exchange |
| [Cornell SQUID](https://jingxuxie.com/sim/advanced/?scene=squid) | Remove or install the scanner puck; position the probe below the face-down sample |
| [Omicron LT STM III](https://jingxuxie.com/sim/advanced/?scene=omicron) | Load the carousel; seat a plate; transfer from load lock through coarse approach |
| [OpenSTM](https://jingxuxie.com/sim/advanced/?scene=openstm) | Unload a magnetic sample; load, cover and approach; retract and uncover |
| [FAU Oxcart](https://jingxuxie.com/sim/advanced/?scene=oxcart) | Transfer to the buffer; dock at the carousel; seat at the analysis stage; chain the handoffs |
| [Bluefors LD450 + FSE](https://jingxuxie.com/sim/advanced/?scene=fse) | Dock, clamp and load the bottom insert; recover and undock |

## Python

From the repository root with Python 3.11+, MuJoCo 3.3.7, NumPy, SciPy and Pillow:

```sh
python advanced/run.py list
python advanced/run.py replay rutgers.exchange
python advanced/run.py replay all
python advanced/contact_check.py
node advanced/check.mjs
```

The bundled data includes geometry, contact MJCF, task starts, motion limits and reference waypoints. Nothing needs to be rebuilt for evaluation. Actuation is bounded; playback uses the same interlocks and measured-state scorer as manual play.

A policy is a callable of one observation. With an importable `mypolicy.py`:

```sh
PYTHONPATH=. python advanced/run.py agent dynacool.index mypolicy:act --seconds 90
```

`act(obs)` runs at 20 Hz. Return `{"arms": {"right": [q1, q2, q3, q4, q5, q6, q7, width]}, "motors": {...}}` or `{}` to hold. Commands are absolute. Arm angles are radians; width is the full jaw opening in metres (0–0.08). Motor units are degrees or mm; only joints marked `powered` accept direct commands in robot mode. Missing commands keep their last targets. Manual joints and guided carriers must be moved by contact. Motor-only tasks, e.g. `squid.position`, may require no grasp.

The observation includes joint positions and rates, tool poses, interlock reasons, step targets and progress. Use `--images` to add 320 × 240 RGB arrays in `obs["rgb"]` (requires an OpenGL context). These are privileged state observations even when images are enabled. Use `--bases bases.json` to override either mounted pose, e.g. `{"left": [-0.35, -0.6, 1.05, 1.57]}` in metres and radians. Check initial clearance after moving stands.

## Scoring and physical scope

`Env(task_id, robot=True)` in `env.py` exposes `m` and `d` to the environment owner. `step(motors, arms=..., ticks=5)` advances 50 ms. Physics runs at 500 Hz; scoring and interlocks run at 100 Hz. Each stage requires all named positions within their tolerances and all absolute speeds below five times that tolerance per second for 120 continuous milliseconds. Stages must pass in order. Progress is completed stages divided by total stages. Starts are deterministic. Numerical failure, timeout and success are reported separately by the evaluator.

Fixture scores and robot scores should be reported separately. Report base locations, contact, progress and elapsed time with robot scores. [Contact checks](contact_check.py) test force transfer, not autonomous approach or full task completion. The two Bluefors and Cornell tests move the part through part of its travel; the other five complete one manipulation step. Run `python advanced/contact_check.py --export` to regenerate the browser inputs. The full DynaCool exchange needs about 2.39 m of vertical clearance.

These are mechanical tasks. Guided, gravity-compensated links and position-dependent constraints approximate retention, handoffs and actuator sequencing; the carriers do not become free objects. Contact geoms on a mechanism interact with external robots but exclude same-component contacts. Joint limits and interlocks control its internal travel. Mass, friction, gripper forces, stops and clearances are approximate. Contact penetration metrics only include collision-enabled pairs. Cable routing is visual. There is no thermal, vacuum, high-voltage, magnetic or atom-scale solver. An STM approach step ends short of the surface. Read the notes beside each model for variant-specific assumptions.

## Assets

Run `python advanced/export.py /path/to/output` to generate standalone visual MJCF and per-scene tasks. Load the `aligned` keyframe in MuJoCo. Use `Env` for live interlocks and task starts: the standalone XML is the mechanism, not the task controller. Use `Env(task_id, robot=True, visual=True)` for the assembled workcell.

For Blender 4.2: `blender -b -P advanced/studio.py -- ldsl --out /tmp/ldsl --blend --views 0 1`. The editable Blender scenes and stills show the default pose; the MuJoCo versions have the joints. To regenerate data, set `ADVANCED_REFS` to the reference root and run `python advanced/build.py`, then `python advanced/robots.py`. Only the Cornell and OpenSTM source imports need STEP files and `cadquery-ocp-novtk` 8.0. Regenerate gallery cards after rendering with `python advanced/export.py /path/to/output --gallery`.
