# iCEBreaker V1.0e FPGA test bench

A three-axis test head presses four passive switches in MuJoCo. A diagnostic FPGA design drives two LEDs and a prewired logic analyzer captures four digital channels. Each task starts with the panel intact, both USB cables seated and the fixture programmed. The first three tasks teach contact control and timing. The fourth uses the captured signals to locate a fault.

[![The iCEBreaker board with its measurement harness](previews/detail.png)](previews/detail.png)

[Full bench](previews/room.png) · [Test head pressing SW1](previews/contact.png) · [MuJoCo camera](previews/pressed.png) · [Release and checksums](https://github.com/jingxuxie/sim/releases/tag/fpga-v1.0.0)

## Run a policy

Download the [FPGA pack](https://github.com/jingxuxie/sim/releases/download/fpga-v1.0.0/fpga.zip) and [WOrkflow_env runtime](https://github.com/jingxuxie/sim/releases/download/fpga-v1.0.0/workflow_env-0.2.0-py3-none-any.whl) into an empty directory. Open a terminal there with Python 3.11 and run the following commands. The reference policy runs on CPU using the prebuilt models and cached Verilog vectors.

```bash
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install ./workflow_env-0.2.0-py3-none-any.whl
python -m zipfile -e fpga.zip .
export SIMENV_ROOT=off
PACK=artifacts/fpga
simenv --plugin "$PACK" evaluate fpga.capture --policy fpga.capture.reference --episodes 3
python "$PACK/verify.py" "$PACK" --episodes 5
```

| Task | What the robot must do | Allowed pulse | Episode limit |
|---|---|---|---|
| `fpga.button_led` | Press SW1, illuminate D4, strobe the CH0 output, then release and clear the button | 18–220 ms | 0.65 s |
| `fpga.capture` | Press SW2 and get a matching pulse on CH1 and CH0 | 30–70 ms | 0.65 s |
| `fpga.sequence` | Press SW2, SW3 and SW4 in order, returning low and clearing the key after each pulse | 20–120 ms per key | 1.80 s |
| `fpga.find_open` | Repeat the sequence, then report which of CH1–CH3 never went high despite a CH0 strobe | 20–120 ms per key | 1.80 s |

Each policy ID is the task ID followed by `.reference`. The reference policy uses observations alone. Initial tip position varies with the reset seed. `fpga.find_open` also selects one internal wire break from the seed. The analyzer end of the broken input is biased low. The connectors appear seated and all keypad signals start low. The task exposes a latched record of which channels went high during the scan.

```python
import simenv

with simenv.make('fpga.capture', plugins=['artifacts/fpga'], observation_mode='state') as env:
    observation, info = env.reset(seed=7)
    print(env.unwrapped.state_names)
    print(env.unwrapped.action_names)
    observation, reward, terminated, truncated, info = env.step(env.action_space.sample())
```

A decision lasts 5 ms with 200 physics steps of 25 µs. The first three actions are normalized XYZ position increments with limits of 0.35, 0.35 and 0.12 mm. During diagnosis, use the three extra actions after `progress` reaches 1. Raise exactly one above 0.5 to report CH1, CH2 or CH3. The head holds its retracted position during reporting. `observation_mode='rgb'` returns a dictionary with `state` and a MuJoCo camera frame. `render_mode='rgb_array'` enables `env.render()`. The studio views of the room, board and test head use Blender Cycles. Open `artifacts/fpga/room.blend` in Blender 4.2 to edit the scene. The distributed pack includes seed-zero waveforms in `captures/`. Open the VCD files in GTKWave and add CH0 through CH3. In `fpga.sequence.vcd` every strobe has a matching input. In `fpga.find_open.vcd` the third strobe occurs while CH3 stays low. `validation.json` records the corresponding edge times and switch forces.

`info` includes digital edge times in seconds, pulse widths in milliseconds, peak force in newtons, travel in metres, fixture connectivity, LED states and the terminal outcome. A channel value of −1 marks an unavailable measurement. Use `reward_mode='sparse'` for +1 on success and −1 on a detected fault. The default dense reward adds the change in measured progress. An idle policy reaches a time truncation. The optional training extra and `simenv train` accept the same pack and task IDs.

## Inspect the recorded runs

The reference policy passed five seeds on each of the four tasks. Compare the [intact sequence](captures/fpga.sequence.vcd) with the [open lead](captures/fpga.find_open.vcd) to see the missing pulse on CH3. The [validation report](validation.json) includes all 20 episodes, 15 checks of the grader and the four seed-zero traces. The [RGB run](rgb-evaluation.json) records a separate camera check.

The [task and grader](task.py), [reference policy](policy.py), [test head](head.xml), [board model](icebreaker_v10e/model.py), [Verilog design](rtl/fixture.v) and [room layout](plan.json) are editable. The release includes these files under `examples/fpga/` and the assembled plug-in under `artifacts/fpga/`.

## Wiring and grading

| Input | J23 | Signal | Relationship to the circuit |
|---|---|---|---|
| CH0 | 7 | P2_7x | D8 red, parity of the four depressed buttons |
| CH1 | 9 | P2_9x | SW2, active high |
| CH2 | 4 | P2_4x | SW3, active high |
| CH3 | 10 | P2_10x | SW4, active high |
| Ground | 5, 11 | GND | Either return completes the circuit. Two spare leads are parked. |

SW1 pulls the user input low. D4 is active low. The diagnostic logic follows `rtl/fixture.v`. `rtl/compile.py` checks the package pins against the KiCad drawing, traces switch and LED nets through the resistor arrays and verifies the harness map. It runs all 16 input combinations through Icarus Verilog. The simulator checks the cached vectors against their source digests. This is a digital combinational test with a 25 µs mechanical sampling interval. It omits analog acquisition, line transients, contact bounce, USB protocol traffic and FPGA timing closure.

The grader checks actual contact and plunger travel each substep. Switch closure requires 0.20 mm and release occurs at 0.06 mm. The tool must withdraw at least 0.4 mm. Fixture limits are 5.3 N and 0.225 mm. Off-target contact, a second pulse before withdrawal, missing signals, timing errors and incorrect diagnoses fail the episode. `verify.py` exercises the reference policies, sensor connections, ground redundancy, incorrect commands and a simulated jammed switch.

## Hardware references and measurement limits

The 1:1 layout comes from the 73 × 37 × 1.6 mm unbroken PCB, with an overhanging Micro-B connector and a populated J23 measurement header. Six bushings support the board. The drawing includes 134 footprint records, 558 pads and 325 drill locations. The source directory, schematic and silk identify V1.0e. Its PCB title block retains V1.0d. An earlier V1.0b photograph provided a color reference. The manufacturer's current shop lists a newer revision. [V1.0e CAD](https://codeberg.org/icebreaker-fpga/icebreaker/src/commit/7ac3d6c14d49333f3d588c4c2785ff4d2ee8614a/hardware/v1.0e) · [Board documentation](https://docs.icebreaker-fpga.org/hardware/icebreaker/) · [V1.0e production video](https://www.youtube.com/watch?v=BSVVRepbt-0) · [Designer’s prototype bring-up](https://www.youtube.com/watch?v=VPH-_nxBasw) · [Commercial family](https://1bitsquared.com/products/icebreaker)

Each of the four KiCad footprints points to `PTS810SJG250SMTRLFS.stp`. I used that C&K SJG variant, with a blue plunger, 0.20 ± 0.10 mm electrical travel and 4.0 ± 1.0 N operating force. The schematic uses the generic key `sw-tact-top-3x4x25`. The exact populated variant, effective moving mass, stiffness curve, damping, surface finish and package heights need measurements on a physical unit. The simulated linear spring is 20,000 N/m with 1.8 N·s/m damping and 0.12 g moving mass. The 0.22 mm mechanical stop and 0.06 mm release point are modeling assumptions. The studio assembly and test head use measured dimensions where available and documented estimates elsewhere. [Switch data sheet](https://www.ckswitches.com/media/1476/pts810.pdf)

The fixture includes a black Saleae Logic 8, a nine-inch SAL-00097 harness and two StarTech UUSBHAUB1 cables with separate mounting heights. The connected parts are fixed in a jig. Their collision envelopes cover exposed spans and housings. Connector insertion, extraction and cable flex would require additional mechanisms. Port offsets, jacket routing and the host feedthrough are estimated. The Cartesian test head is a custom fixture. [Analyzer](https://downloads.saleae.com/specs/logic_8_data_sheet.pdf) · [Harness](https://www.saleae.com/products/wire-harness-97) · [USB drawing](https://media.startech.com/downloads/image/UUSBHAUBxx_Diagram.pdf)

PCB artwork © 2019 Piotr Esden-Tempski and 1BitSquared. The derived drawing and board geometry are available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Adaptations include recentering, Y reversal, tessellation, 3D package geometry and the fixture's header configuration. Asset metadata preserves attribution, calibration and build digests.

## Author a new revision

Run the following commands from the directory where you extracted `fpga.zip`. The editable sources are in `examples/fpga`. Use the checked-in compact drawings for normal builds. Regenerating the board drawing requires `sexpdata`, Shapely 2.1 or later and the referenced KiCad file. Run `python examples/fpga/extract_board.py PATH_TO_PCB` and review the resulting drawing hash in `icebreaker_v10e/design.json`. Regenerate the vectors with `python examples/fpga/rtl/compile.py` after electrical changes. That step requires `iverilog` and `vvp`.

For a fresh studio build set `BLENDER_BIN` to Blender 4.2, then run the following in Bash from that same directory. Set `CAD` to the pinned iCEBreaker checkout. Use a new destination for each build. A plan-only exit status of 2 indicates the plan needs review. The supplied plan contains the calibrated positions and camera views.

```bash
export SIMENV_ROOT=off
src=examples/fpga
out=runs/fpga-revision
plugins=()
for asset in icebreaker_v10e logic8 logic8_harness usb_dut usb_logic
do
    simenv asset build "$src/$asset" --output "$out-assets/$asset" --render studio || exit 1
    plugins+=(--plugin "$out-assets/$asset")
done
simenv "${plugins[@]}" author start "$out" 'Assemble the wired iCEBreaker V1.0e and Logic 8 bench' --reference "$CAD/img/icebreaker-v1_0b-legend.jpg" --plan-only || test "$?" = 2
cp "$src/plan.json" "$out/plan.json"
simenv author build "$out" --render studio
```

Inspect `current/scene/room.png`, `detail.png` and `quality.json` in that workspace. Run `python examples/fpga/package.py runs/fpga-revision/current artifacts/fpga-revision` and point the verification command at the new pack. The room contains the five mounted assets. Loading a task adds the actuated head at the board origin. To render the loaded switch, run the following command. It saves the measured pose, force and LED state next to the image.

```bash
python examples/fpga/render_press.py artifacts/fpga-revision \
    runs/fpga-revision/current/scene/room.blend artifacts/fpga-revision/previews/contact.png \
    --blender "$BLENDER_BIN"
```
