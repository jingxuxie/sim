# From the optical diagrams to the model

Open [Montana](https://jingxuxie.com/sim/optics/?setup=montana), [attoDRY2100 free space](https://jingxuxie.com/sim/optics/?setup=atto-free) or [attoDRY2100 fiber](https://jingxuxie.com/sim/optics/?setup=atto-fiber). Enter an ID below in **Component**, select the result and choose **Inspect**. A dotted name identifies a surface or control inside a component: search for `spec` to find `spec.ccd`. Number ranges include both ends. IDs are local to a setup; for example, `g2` is a correlation fiber on Montana and a steering mirror on attoDRY.

The diagrams determine the optical connections. Photos guide the shape, finish and mounting. Positions, focal lengths, filter contents and hidden internals are estimates. The original diagrams and photos remain in the lab's local `images` directory. Photo numbers below refer to file endings such as `_296_2.jpg`.

## What identifies the hardware

| Local photo or diagram | Evidence and modeling choice |
|---|---|
| Montana 302–304, 306, 308 | Black partitions, silver table, optics on posts, side window, tall cryocooler and hoses. The [Montana Cryostation](https://www.montanainstruments.com/support/product-documentation) series is identified; the revision, objective and internal sample mount are estimated. |
| Autodry_2100 296–300 | Raised black breadboard on the silver cabinet, red-topped vertical optical cage, fork clamps and tall columns beside the main table. The official name is [attocube attoDRY2100](https://www.attocube.com/en/products/cryostats/closed-cycle-cryostats/attodry2100); see the [cabinet dimensions](https://www.attocube.com/application/files/7417/1472/2467/closed_cycle_cryostat_attodry_attodry2100-dimensions.png). The drawings distinguish the two board layouts. |
| Autodry_2100 293–295 | The blue-gray enclosure reads [Spectra-Physics InSight X3+](https://www.spectra-physics.com/medias/sys_master/spresources/h56/he8/10008166268958/InSightX3Plus2022-Datasheet/InSightX3Plus2022-Datasheet.pdf). M Squared branding is visible; the compact source uses [SolsTiS](https://m2lasers.com/images/SolsTIS_Datasheet_0818.2.pdf) as a family reference. Its exact model is unconfirmed. |
| Montana 304; Autodry_2100 295, 298; detector labels in the diagrams | The cream and gray spectrometers use the [Andor Kymera](https://andor.oxinst.com/products/kymera-spectrographs) housing and [Shamrock dual-port design](https://andor.oxinst.com/downloads/uploads/Andor_Shamrock-303_Manual.pdf) as references. The diagram names [GEMINI](https://nireos.com/product/gemini-interferometer/), FLIR, APD, CCD, CMOS and a streak camera. Camera and spectrograph variants, including the Hamamatsu-style streak housing, are approximations. |

## Montana · `Montana/montana_setup.png`

| Diagram feature | Component IDs in beam order |
|---|---|
| Focused broadband white source; Ti:sapphire and OPO; 532 nm DPSS | `wl` → `wl1` → `wl2`; `tisa` → `opo` → `opo_turn` → `opo_pick`; `green` → `green_m` → `clean` → `pump_pick` |
| Common excitation rail | `entry` → `stop` → `pump_spec` → `pump_pol` → `align` → `nd1`–`nd3` → `ex1`–`ex5` |
| Diagonal expander and power-meter branch | `ex_iris` → `exp1` (75 mm) → `stop_xy` → `exp2` (125 mm) → `meter_pick`; diverted beam → `meter_l` (125 mm) → `meter` |
| Space for polarization optics, LED 2 and cryostat | `launch` → `m1` → `led2_bs` → `m2` → `window0` → `window1` → `bs` → `cryo.objective` → `cryo.sample`. `led2` → `led2_fold` joins at `led2_bs`. The extra rail space is left open. |
| Sample image and LED 1 | `bs` → `tube_l` (300 mm) → `collect_pick` → `flir_bs` → `flir`. `led1` → `led1_fold` → `led1_field` joins at `flir_bs`. |
| Blackout-box relay and auxiliary fiber | `collect_pick` → `c1`–`c3` → `c_iris` → `c_lens` (750 mm) → `pick_iris` → `fiber_pick`. Fiber branch: `fib1` → `fib2` → `fiber`. |
| Flip filters, relay lenses and analysis wheels | `lp0`–`lp2` → `c4` → `cl0` (100 mm) → `ci0` → `cl1` (100 mm) → `cw0` → `cl2` (175 mm) → `cw1` → `ci1` → `c5` |
| Polarization analysis, g² fiber, APD or spectrometer | `retarder` → `analyzer` → `g2_pick` → `g2`, or `to_spec` → `objective_l` (250 mm) → `apd_pick` → `apd` or `spec`. The g² branch ends at the fiber; it does not simulate an external correlator. |

## attoDRY2100 · `Autodry_2100/autodry_main.png`

Both configurations retain the main table. The free-space board connects through paired tubes; the fiber board instead connects to the launchers and the spectrometer side port. Diagram colors distinguish routes: `x3.green` denotes the **1040 nm** fixed output, distinct from the **532 nm** source `green`.

| Diagram feature | Component IDs in beam order |
|---|---|
| Shared shutter and fixed output | `x3.green` → `shutter` → `fix1` → `fhwp` → `fpbs` → `fix2` → `fix_i` → `fix3` → `fix_j` → `fix4` |
| Tunable output and common rail | `x3.red` → `shutter` → `tun1` → `thwp` → `tpbs` → `tun2` → `tun_i0` → `tun_i1`. The two paths meet at `tun_pick` → `rail` → `vnd`. |
| Fiber launchers | `ms` → `chop1` → `ms_fold1` → `ms_fold2` → `ms_fc`; `green` → `g1` → `chop2` → `g2` → `green_fc` |
| Excitation lift and return drop | `ex_up` → `up1` → `up2` → `ex_tube` → `ex_tube_i` → `tube`. Return: `tube` → `ret_i` → `ret_m` → `down1` → `down2` → `d1`. Columns: `up`, `down`. Nominal heights above the table: 130 → 525 → 230 mm. |
| CCD/CMOS spectrometer | Past `time` and `ultra`: `sm1` → `sm2` → `sp_i0` → `sp_i1` → `sm3` → `sm4` → `focus` (125 mm) → `spec` |
| GEMINI and APD | `time` → `t1` → `t2` → `t_i` → `gemini` → `t_j` → `apd` |
| Streak camera and third periscope | `ultra` → `s1` → `s_i` → `sd1` → `sd2` (230 → 130 mm on column `sd`) → `s_j` → `s2` → `s_l` (150 mm) → `streak` |

### Raised boards

The assumed board surface is 400 mm above the table; its beam axis is another 125 mm up. The side-view tower folds the beam downward at `cryo.turn` through `cryo.objective` to `cryo.sample`.

| Board diagram | Component IDs |
|---|---|
| `autodry_board_free_path.png` · excitation | `port_i` → `r1` → `r2` → `b1` → `l1` (75 mm) → `pinhole` (Ø60 µm) → `l2` (100 mm) → `b2` → `r3` → `stop` → `clean` → `r4` → `b3` → `bs` → `img_pick` → `cold_i` → `cryo` |
| Free-space collection | Through `bs` → `r5` → `r6` → `r7` → `exit_i` → return tube |
| `autodry_board_fiber_path.png` · excitation | `ms_fc` or `green_fc` → `port` → `atten` → `f1` → `half` → `quarter` → `f2` → `bs` → `cold_i` → `cryo` |
| Fiber collection | Through `bs` → `img_pick` → `r1` → `r2` → `receive` → `spec.fiber` |
| Both boards · imaging | `led` and `flir` share `led_bs`. `img_pick` is a flip beamsplitter on the free-space board and a flip mirror on the fiber board. |

In both labs, the modeled objective is 4 mm (NA 0.50) and the fiber couplers use 8 mm optics. Inside `spec`, follow `spec.slit` or `spec.side` → `spec.input` → `spec.collimate` → `spec.grating` → `spec.focus` → `spec.output` → `spec.ccd` or `spec.cmos`. The two curved mirrors use 328 mm focal lengths. The other attoDRY spectrometer has `streak.streak` and `streak.cmos`. Look for `table`, `board` (attoDRY only), `hood` and `services` for supports, shields and cables.

## Thorlabs component references

Product pages show the part; each PDF is a dimensioned drawing. These references guide the geometry, not the spectral calibration. In particular, the single-wavelength waveplates represent ideal retarders, the 50 µm pinhole housing holds a modeled 60 µm aperture, and the translation stages have custom travel and drives.

| Hardware | Product and drawing |
|---|---|
| Steel post, locking holder, fork | [TR2](https://www.thorlabs.com/item/TR2) ([PDF](https://media.thorlabs.com/globalassets/items/t/tr/tr2/tr2/0335-e0w.pdf)) · [PH2E](https://www.thorlabs.com/item/PH2E) ([PDF](https://media.thorlabs.com/globalassets/items/p/ph/ph2/ph2e/6555-e0w.pdf)) · [PH3E](https://www.thorlabs.com/item/PH3E) ([PDF](https://media.thorlabs.com/globalassets/items/p/ph/ph3/ph3e/6556-e0w.pdf)) · [CF125](https://www.thorlabs.com/item/CF125) ([PDF](https://media.thorlabs.com/globalassets/items/c/cf/cf1/cf125/cf125-e0w.pdf)) |
| Spring-loaded post thumbscrew | [TS6H/M](https://www.thorlabs.com/item/TS6H/M) ([metric thread and hex size](https://www.thorlabs.com/catalogpages/Obsolete/2021/SS4MS5C.pdf#page=8)) |
| Two-screw kinematic mirror | [KM100](https://www.thorlabs.com/item/KM100) ([PDF](https://media.thorlabs.com/globalassets/items/k/km/km1/km100/6628-e0w.pdf)) · [BB1-E02](https://www.thorlabs.com/item/BB1-E02) ([PDF](https://media.thorlabs.com/globalassets/items/b/bb/bb1/bb1-e02/3541-e0w.pdf)) |
| Lever iris | [ID25](https://www.thorlabs.com/item/ID25) ([PDF](https://media.thorlabs.com/globalassets/items/i/id/id2/id25/0154-e0w.pdf)) |
| Flip carrier, flip adapter and beam block | [TRF90](https://www.thorlabs.com/item/TRF90) ([PDF](https://media.thorlabs.com/globalassets/items/t/tr/trf/trf90/12129-e0w.pdf)) · [FM90](https://www.thorlabs.com/item/FM90) ([PDF](https://media.thorlabs.com/globalassets/items/f/fm/fm9/fm90/6597-e0w.pdf)) · [LB1](https://www.thorlabs.com/item/LB1) ([PDF](https://media.thorlabs.com/globalassets/items/l/lb/lb1/lb1/0179-e0w.pdf)) |
| Fixed lens, beamsplitter and cage plate | [LMR1](https://www.thorlabs.com/item/LMR1) ([PDF](https://media.thorlabs.com/globalassets/items/l/lm/lmr/lmr1/0001-e0w.pdf)) · [LB1676-A](https://www.thorlabs.com/item/LB1676-A) ([PDF](https://media.thorlabs.com/globalassets/items/l/lb/lb1/lb1676-a/4641-e0w.pdf)) · [BSW10](https://www.thorlabs.com/item/BSW10) ([PDF](https://media.thorlabs.com/globalassets/items/b/bs/bsw/bsw10/8673-e0w.pdf)) · [CP02](https://www.thorlabs.com/item/CP02) ([PDF](https://media.thorlabs.com/globalassets/items/c/cp/cp0/cp02/0774-e0w.pdf)) |
| Translation stage and pinhole | [MT1](https://www.thorlabs.com/item/MT1) ([PDF](https://media.thorlabs.com/globalassets/items/m/mt/mt1/mt1/3061-e0w.pdf)) · [P50K](https://www.thorlabs.com/item/P50K) ([PDF](https://media.thorlabs.com/globalassets/items/p/p5/p50/p50k/ttn236915-e0w.pdf)) |
| Rotation mount and retarders | [RSP1](https://www.thorlabs.com/item/RSP1) ([PDF](https://media.thorlabs.com/globalassets/items/r/rs/rsp/rsp1/0131-e0w.pdf)) · [WPH10E-633](https://www.thorlabs.com/item/WPH10E-633) ([PDF](https://media.thorlabs.com/globalassets/items/w/wp/wph/wph10e-633/ctn002062-e0w.pdf)) · [WPQ10E-633](https://www.thorlabs.com/item/WPQ10E-633) ([PDF](https://media.thorlabs.com/globalassets/items/w/wp/wpq/wpq10e-633/ctn001522-e0w.pdf)) |
| Continuous ND filter, six-slot wheel and chopper | [NDC-50C-4M](https://www.thorlabs.com/item/NDC-50C-4M) ([PDF](https://media.thorlabs.com/globalassets/items/n/nd/ndc/ndc-50c-4m/10656-e0w.pdf)) · [FW1A](https://www.thorlabs.com/item/FW1A) ([PDF](https://media.thorlabs.com/globalassets/items/f/fw/fw1/fw1a/0186-e0w.pdf)) · [MC1F10](https://www.thorlabs.com/item/MC1F10) ([PDF](https://media.thorlabs.com/globalassets/items/m/mc/mc1/mc1f10/2597-e0w.pdf)) |

The 73.8 × 36.3 mm stainless CF125 fork has a counterbored slot with 31.5 mm of bolt adjustment and stepped fingers that grip the 4.7 mm pedestal lip. Each fork bolt sits over a tap on the 25 mm table grid. For the post and base screws, **5 mm** is the width across the flats of the blue screwdriver’s hex tip; **M6 × 1** specifies the thread. One counterclockwise turn backs the screw out 1 mm.

The [KM100 drawing](https://media.thorlabs.com/globalassets/items/k/km/km1/km100/6628-e0w.pdf) specifies ¼″-80 rear adjusters and a 5/64″ (2.0 mm) hex. Use the red **2 mm** driver (`fine`) on the upper (`tip`) or lower (`tilt`) knob. A clockwise turn from the rear advances the screw 25.4/80 = 0.3175 mm toward the mirror, steering it about 0.48° around the modeled pivot. Both knobs stay attached. The separate screw that retains the glass is not an adjustment axis.

The [fasteners](fasteners.py) on the installed bench optics stay captive. On [selected pedestals](mounts.py), a 60° bolt release enables radial travel along the fork slot and up to ±20° of swivel around the original hole. The holder counter-rotates to keep the optic facing the same way. This coupling, the release and travel limits, socket clearances, and post slip are simulation choices. The [tool tray](drivers.py) holds two straight hex screwdrivers (145 mm and 172 mm long) and a matching pair of L-shaped Allen keys. The tool dimensions and mass properties approximate generic hand tools.

### Laser viewing cards

The [card models](cards.py) use the dimensions, nominal 4 g mass and detection bands in the Thorlabs drawings. Each 53.3 × 86.4 mm card has a 30.5 mm high sensing strip.

| Card and drawing | Wavelengths that produce a visible spot |
| --- | --- |
| [VRC3](https://media.thorlabs.com/globalassets/items/v/vr/vrc/vrc3/ttn351773-e0w.pdf) | 300–540 nm |
| [VRC2](https://media.thorlabs.com/globalassets/items/v/vr/vrc/vrc2/19180-e0w.pdf) | 400–640 nm and 800–1700 nm |
| [VRC7](https://media.thorlabs.com/globalassets/items/v/vr/vrc/vrc7/vrc7-e0w.pdf) | 700–1400 nm |

The simulator shows an illustrative glow only on the front of the sensing strip. It omits charging and afterglow. The card blocks the beam even when no spot appears; light passes through the lanyard slot.

### Reading the wheels

View the numbered face with **Inspect**. The manufacturer drawings and photos above set the scale direction, aperture positions and housing dimensions.

- **RSP1** (for example, `quarter` on the fiber board): 56.4 mm housing, 2° ticks, fixed top index. The clockwise graduations pass the index as you rotate the plate counterclockwise. The installed plate’s axis follows the rotor. Its clear, colorless glass is a visual material; the optical solver uses the installed plate type and axis to calculate polarization.
- **FW1A** (`atten` on the fiber board, `nd1`–`nd3` on Montana): 100 mm wheel with six 24.1 mm clear apertures centered 34.8 mm from the axle. Each 60° turn advances one station. The split rail sits on a post adapter. The optics and web view reflect slot edits; the contact shapes and exported stills use the initial configuration (slot 1 empty, five fitted filters). The mounting adapter and filter colors are estimates; the model does not simulate the detent spring.
- **NDC-50C-4M** (`vnd` on the attoDRY main table): 63.5 mm dial, 1° ticks, counterclockwise graduations. The joint starts at the low-density end of the coating: 0° on the control corresponds to 90° on the engraved scale at the nominal beam position. Turning through 270° raises optical density (OD) from 0.04 to 4.0. The remaining quadrant is clear. The solver evaluates OD at the ray's actual crossing, so moving the post can also change transmission. Blender and the live view shade the rotating coating continuously; standalone MuJoCo approximates it in 3° slices.

Sources and dimensions: [mounts.py](mounts.py), [machines.py](machines.py), [furniture.py](furniture.py). Coordinates and settings: [layouts.py](layouts.py). [Clearance audit](data/clearances.json).
