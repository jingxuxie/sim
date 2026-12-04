# Advanced instrument tasks

[Open the gallery](https://jingxuxie.com/sim/advanced/) · [Run the mobile STM example](https://jingxuxie.com/sim/advanced/?scene=modular&task=modular.dock&mode=demo) · [Task definitions](tasks.json) · [Sources and credits](SOURCES.md)

The seven instrument configurations offer 21 mechanical tasks. Each task runs in live MuJoCo in a browser or Python. To try the mobile example, open it and select **Run robot**. The right robot drives up, presses the head onto its connector and aligns the tip using the powered stages.

| Instrument | Task IDs | What to do |
|---|---|---|
| [Dilution refrigerator](https://jingxuxie.com/sim/advanced/?scene=dilution) | `dilution.expose`, `dilution.seat`, `dilution.wiring` | Exchange the shielded carrier or reseat a side wiring module. |
| [Modular STM](https://jingxuxie.com/sim/advanced/?scene=modular) | `modular.dock`, `modular.exchange`, `modular.deliver` | Dock the desktop head, exchange a braced tip or deliver a head using the radial arm. |
| [Transport cryostat](https://jingxuxie.com/sim/advanced/?scene=transport) | `transport.open`, `transport.index`, `transport.exchange` | Open the sample port, index and seat the puck or run a full exchange. |
| [Scanning SQUID](https://jingxuxie.com/sim/advanced/?scene=squid) | `squid.remove`, `squid.install`, `squid.position` | Exchange the scanner puck or position the probe beneath the sample. |
| [Low-temperature STM](https://jingxuxie.com/sim/advanced/?scene=ltstm) | `ltstm.load`, `ltstm.sample`, `ltstm.transfer` | Load the carousel, seat a plate or transfer it from the load lock through coarse approach. |
| [Titanium atom probe](https://jingxuxie.com/sim/advanced/?scene=atom) | `atom.buffer`, `atom.dock`, `atom.stage`, `atom.exchange` | Transfer a carrier to the buffer, dock at the carousel, seat at the analysis stage or chain the handoffs. |
| [Bottom-loading fridge](https://jingxuxie.com/sim/advanced/?scene=loader) | `loader.load`, `loader.recover` | Dock, clamp and load the bottom insert, or recover and undock. |

## Inspect and operate

Drag to orbit, right-drag to pan and scroll to zoom. Across the seven models there are 103 instrument viewpoints, including 16 cross-sections. Use **Section** to move a cut plane in millimetres. **Keep angle** preserves your angle and zoom as you switch assemblies. **Stills** opens Blender renders; **View in 3D** returns to the corresponding viewpoint.

A **live cutaway** hides surfaces without removing their collision shapes. An **assembly preview** shows a preset pose or extra hardware, such as the installed vacuum jacket. It pauses the task and hides the robots. Select **Back to task** to return to the live state.

- **Instrument controls:** click a moving part to find its control, or select **Play task** and **Follow task steps** to replay a guided sequence.
- **Dual Panda · floor stands:** operate two grippers from fixed mounts. Both robot configurations include two wrist views and an overhead view.
- **Dual Panda · wheels & lifts:** hold an arrow to drive or turn either base; release to brake. Set the arm height with the slider. **Drive · floor plan** shows each base and its matching parking ring.
- **[Gripper contact test](https://jingxuxie.com/sim/advanced/?scene=dilution&mode=grasp):** press **Play motion** with the fingers engaged, then choose **Keep jaws clear** and replay. Compare measured travel. Each instrument has one test that starts with the fingers beside the part.

## Evaluate a policy in Python

From the repository root with Python 3.11+, MuJoCo 3.3.7, NumPy, SciPy and Pillow:

```sh
python advanced/run.py list
python advanced/run.py agent modular.dock example_policy:act --mobile
PYTHONPATH=. python advanced/run.py agent transport.index mypolicy:act --mobile --seconds 90
```

The last command assumes an importable `mypolicy.py`. Omit `--mobile` for fixed stands. The bundled models are ready to evaluate; no downloads or rebuilds are needed.

The evaluator calls `act(obs)` at 20 Hz. Return a dictionary with any of these keys. Both `arms` and `drive` accept `left`, `right` or both.

| Key | Example value | Meaning |
|---|---|---|
| `arms` | `{"right": [q1, q2, q3, q4, q5, q6, q7, width]}` | Seven absolute angles in radians and the full jaw opening in metres (0–0.08). |
| `drive` | `{"right": [0.20, 0.0, 0.78]}` | Forward speed (±0.38 m/s), turn rate (±1 rad/s, positive left) and absolute mounting height (0.68–1.88 m). Mobile only. |
| `motors` | `{"lab.coarse_x": 1.2}` | Absolute positions in mm or degrees for powered instrument joints, here on the scanning SQUID. |

Omitted commands keep their last targets. **Returning `{}` does not stop a moving base.** Send `{"drive": {"right": [0, 0, height]}}` to brake the right base. Drive commands actuate two wheels and a telescoping lift; the chassis moves through wheel contact with the floor. In both robot modes, manual joints have no assist drives and must move by contact. A task involving only powered joints, such as `squid.position`, needs no grasp.

Observations include joint positions and rates, tool poses, interlock reasons, the current instruction, step targets and progress. In mobile mode, `obs["drive"][side]` includes chassis `pose` (x, y, yaw), `velocity`, `height`, wheel rates, `target`, `bay` (x, y, radius), `distance` to its center, total `path` and greatest displacement from the start (`travel`). `arrived` records a completed approach. Until then, the instrument step `target` is empty.

Use `--images` to add three 320 × 240 RGB arrays under `obs["rgb"]` (requires OpenGL). The policy still receives privileged state. Use `--bases bases.json` to override starting positions, e.g. `{"left": [-0.7, -2.1, 0.78, 1.57]}` for x, y, mounting height and yaw in metres and radians. On wheels, x and y locate the chassis axle; the arm sits 40 mm forward. Parking zones stay fixed. Check initial clearance after changing a pose.

## Scoring and physical scope

The evaluator reports success, failure and timeout separately. Starts are deterministic. Physics runs at 500 Hz; interlocks and scoring update at 100 Hz. To step manually, create `Env(task_id, mobile=True)` or `Env(task_id, robot=True)` in [env.py](env.py). Call `step(motors, arms=..., drive=..., ticks=5)` to advance 50 ms.

- **Mobile approach:** either base must have displaced at least 0.30 m from its start and stopped inside its own 0.21 m radius ring. The measured speed must stay below 0.025 m/s and the turn rate below 0.06 rad/s for 150 ms in the ring. This earns one step; the bases can then reposition. Instrument steps cannot score before arrival.
- **Instrument steps:** all named positions must be within tolerance and absolute speeds at most five times the respective tolerance per second for 120 continuous milliseconds. Steps pass in order. Progress is completed steps divided by total steps, counting the approach once in mobile mode.
- **Failure:** numerical failure ends the run. A mobile platform also fails if it tips more than about 16.3° from vertical or penetrates the other platform or the instrument by more than 0.5 mm. Shallower overlaps flag `base_contact`. Normal wheel contact with the floor does not count as a platform collision.

Report fixture, fixed-arm and mobile scores separately. For robot runs, include starts, elapsed time, progress, contact and whether privileged state was available. For mobile runs also report arrival, travel and platform collisions.

Guided, gravity-compensated links and interlocks approximate retention and handoffs. Carriers stay on guides. Instrument components interact with external robots through simplified contact shapes; limits and interlocks govern internal travel. Mass, friction, gripping forces and clearances are estimates. Penetration metrics cover only enabled contact pairs. Cables are visual. The models do not solve cooling, pressure, electric or magnetic fields, or atom-scale interactions. STM approaches stop short of the surface. See the model notes for each instrument's assumptions.

## What is tested

```sh
python advanced/run.py replay modular.exchange
python advanced/run.py replay all
python advanced/contact_check.py
node advanced/check.mjs
```

The [browser-engine check](check.mjs) runs 21 fixture sequences, 21 mobile approaches, seven paired gripper tests and the mobile `modular.dock` policy. The contact tests verify short motions from prepared poses. The [Python](example_policy.py) and [browser](example-policy.mjs) docking policies use measured state and a known pickup location. The default run travels about 0.88 m and finishes in about 12.6 simulated seconds. This is the only full mobile task demonstrated from home.

## Rebuild or export

- **MuJoCo:** run `python advanced/export.py /path/to/output` to export visual MJCF and per-scene tasks. Load the `aligned` keyframe. The XML contains the mechanism; use `Env` for task starts, scoring and interlocks. Add `visual=True` for the assembled robot workcell.
- **Blender 4.2:** run `blender -b -P advanced/studio.py -- dilution --out /tmp/scenes/dilution --blend --views 0 1 8` to save an editable scene and selected stills. The script sets visibility and pose per view; the interactive section planes are browser features.
- **Source data:** set `ADVANCED_REFS` to the reference root and run `python advanced/build.py`, `python advanced/robots.py` and `python advanced/contact_check.py --export`. Only the scanning SQUID requires STEP files (under `scanning_squid/step/`) and `cadquery-ocp-novtk` 8.0. Include view 0 for each instrument: the renderer fits the whole installation and writes the live camera position to `overview.json`. Run `python advanced/export.py /path/to/output --gallery` to refresh both galleries.
