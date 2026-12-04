# Advanced instruments: sources and credits

[Return to the task guide](README.md) · [Browse the gallery](https://jingxuxie.com/sim/advanced/)

These are mechanical reconstructions. Published dimensions describe the cited hardware; task tolerances, interlocks and force limits are benchmark choices. A part drawn from CAD may have a simpler MuJoCo contact shape. Enclosed transfers use guided joints, and cables are visual. [Scoring and physical scope](README.md#scoring-and-physical-scope) explains what the benchmarks measure.

The local reference collection of photographs, videos, drawings, manuals and vendor models is **not republished** here. The gallery images are renders of the simulation. The two scenes that include geometry converted from open CAD are Cornell SQUID and OpenSTM. Their credits and reuse terms follow below. Product names identify the reference hardware; they do not imply manufacturer endorsement.

## Bluefors LD450sl with QCage.24

[Bluefors LD specifications](https://bluefors.com/products/dilution-refrigerator-measurement-systems/ld-dilution-refrigerator-measurement-system/), [model name changes](https://bluefors.com/news/increased-cooling-power-specifications-for-bluefors-dilution-refrigerators/) and the [LDsl cutaway](https://ldsl-system.bluefors.com/) identify the former LD400sl and its two side ports for wiring. The model uses the specified 294 mm mixing-chamber flange diameter. [Quantum Machines / QDevil, QCage Configurations, p. 4](https://quantummicrowave.com/wp-content/uploads/2025/12/QCage-Configurations-Catalog.pdf#page=4) gives the Q423 shield envelope and 74.5 mm mounting footprint; [Bluefors carrier photographs](https://bluefors.com/products/quantum-io/qcage/) show how the leads and covers are arranged.

The pairing is a proposed warm service setup. Stage spacing, frame, bolt locations and cable paths are estimates. The exchange jack, fork, captive screws and linked shield motion are fixtures designed for these tasks. The [parametric model](fridges.py) contains no vendor cutaway mesh.

## Rutgers modular STM

Angela M. Coe, Guohong Li and Eva Y. Andrei, Rutgers University: [4 K, 9 T UHV platform, § II and Figs. 1–8](https://arxiv.org/abs/2404.05002), [quick-connect head, §§ II–VI](https://arxiv.org/abs/2403.01530), and [laboratory photographs and walkthrough](https://www.physics.rutgers.edu/~eandrei/gallery/uhv-stm.html). [Head patent US11474127B2](https://patents.google.com/patent/US11474127B2/en) and [transfer patent WO2019209592A2](https://patents.google.com/patent/WO2019209592A2/en) illustrate related designs. This installation uses a modified attoDRY1100.

The papers report a 92 g, 55.5 mm tall head with a maximum diameter of 36 mm and tip travel of 8 × 4.5 × 10 mm. The [scene](stm.py) shows separate copies at the ambient dock and in vacuum. The radial fork travels 422 mm along one modeled leg of its rated 760 mm stroke. The carousel lift is 50.8 mm; the robot moves the collar directly. Spring forces and fits are uncalibrated. The head preprint reports inconsistent insertion forces: 300 gf converts to 2.94 N, whereas the text gives 0.29 N.

## Quantum Design PPMS DynaCool 9 T

Quantum Design’s [9 T system specifications, p. 4](https://www.qdusa.com/siteDocs/productBrochures/1307-010.pdf#page=4), [sample-chamber section, p. 1](https://qdusa.com/siteDocs/appNotes/PPMS_Sample_Chamber_Wiring.pdf#page=1), and [user manual 1307-110 Rev. D0, §§ 1.5 and 2.3](https://sites.science.oregonstate.edu/~tatej/TateLabWiki/lib/exe/fetch.php?media=manuals%3Adynacool_ppms_user_manual_1307-110_rev.d0.pdf#page=19) document the 23 mm puck, 25 mm clear bore, lever-operated cup and keyed seat. At room temperature the blank puck surface is 891.5 mm below the opening. [Tsinghua University installation photographs](https://www.phys.tsinghua.edu.cn/info/1278/6412.htm) inform the exterior.

The [model](measurement.py) assumes a vented chamber at zero field. Shaft length, lever angles, connector travel and forces are estimates. The clamp halves move together, and the seal travels with the baffle assembly.

## Cornell scanning SQUID microscope

D. Low, G. M. Ferguson, Alexander Jarjour, Brian T. Schaefer and Katja C. Nowack, Nowack Lab, Cornell University (2021), [Design files for a scanning superconducting quantum interference device operated in a cryogen-free dilution refrigerator](https://doi.org/10.5281/zenodo.4768358), **[CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/)**. See also the [instrument paper, Fig. 1 and § II](https://doi.org/10.1063/5.0047652).

The [adaptation](fridges.py) triangulates, reorients, colors and assembles selected STEP parts of the BF-LD400 insert: cold finger, housing and windows, sample holder, scanner base, brackets, Macor plates and sensor board. The dataset describes the board as approximate and credits attocube and McMaster-Carr for separate supplier files. Those supplier meshes are not imported. The jig, coupled screw banks, stage envelopes and contact shapes are approximations. Fine Z uses 100 µm of travel; the 16 µm target gap is a task setting, not a calibrated sensing height.

## Scienta Omicron LT STM III / MULTIPROBE LT S

[Scienta Omicron’s product photographs](https://scientaomicron.com/en/products-solutions/SPM/LT-STM-Lab) and [LT STM III brochure, pp. 4, 6 and 10](https://scientaomicron.com/Downloads/Brochures/SPM/LT_STM_III_SO_Brochure.pdf#page=10) show the suspended head, three shield settings, magnetic rod, six-position carousel and pincer. The [Paul Scherrer Institute plate drawing](https://www.psi.ch/sites/default/files/import/sls/xtreme/Station1_IntroEN/2018-02-Omicron-Plate.pdf) describes a compatible 18 × 15 × 1 mm plate, 21 mm including the flag. It does not specify the receiver fit.

The [S configuration](stm.py) uses the documented 5 × 5 × 10 mm coarse tip travel. One active pocket carries one guided plate. Bench size, rod stroke, shield angles and retention are estimates. Indexing and shield selection are commanded rather than actuated by a multi-axis wobble stick.

## OpenSTM

Weilin Ma (Dimsmary), [OpenSTM, revision f418005](https://github.com/Dimsmary/OpenSTM/tree/f418005b7db2896f61c39863710af142641fe801/3DModels), [repository license](https://github.com/Dimsmary/OpenSTM/blob/f418005b7db2896f61c39863710af142641fe801/LICENSE.txt), and [HardwareX 17, e00504 (2024)](https://doi.org/10.1016/j.ohx.2023.e00504).

**The original hardware and the derived OpenSTM hardware design in this repository, including its adapted geometry, are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).** The [adaptation](openstm.py) triangulates and places six machined STEP parts and the lower shell STL, adds materials and contact shapes, and adds a tray, sample nest and guided motions. The upstream Python control software is not included. The slider moves the sample toward the tip. Magnetic retention is approximated; the 100 µm stop is a benchmark clearance.

## FAU Oxcart titanium atom probe

Peter Felfer, Benedict Ott, Mehrpad Monajem, V. Dalbauer, M. Heller, J. Josten and C. Macaulay, [*An Atom Probe with Ultra-Low Hydrogen Background*, Microscopy and Microanalysis 28, 1255–1263 (2022)](https://doi.org/10.1017/S1431927621013702). See [FAU installation photographs](https://www.gmp.tf.fau.de/equipment/microscopy-and-analysis/atomprobe-oxcart/) and [Peter Felfer’s hardware repository, revision 8b98548](https://github.com/peterfelfer/Oxcart/tree/8b985484d738cbd412e027a4a9271681ee155cae). The original hardware design is licensed under [GPLv3](https://github.com/peterfelfer/Oxcart/blob/8b985484d738cbd412e027a4a9271681ee155cae/LICENSE).

The [parametric reconstruction](measurement.py) uses the A-12 v129 layout and regular 25 × 19.5 × 9 mm carrier as references. It does not bundle FAU CAD or control software. Carrier handoffs, pin angles, masses and clearances are approximations. The analysis stage stays in its transfer pose. The laser upgrade and cryogenic suitcase are omitted.

Funding acknowledgements for the **original instrument** at Friedrich-Alexander-Universität Erlangen-Nürnberg:

- [HydMet](https://cordis.europa.eu/project/id/805065): This project has received funding from the European Research Council (ERC) under the European Union's Horizon 2020 research and innovation programme (grant agreement No 805065).
- [Laser upgrade](https://gepris.dfg.de/gepris/projekt/516600907?language=en): Funded by the Deutsche Forschungsgemeinschaft (DFG, German Research Foundation) – project number 516600907.

## Bluefors LD450 with Fast Sample Exchange

[Bluefors Fast Sample Exchange](https://bluefors.com/products/cryogenic-measurement-system-options/fast-sample-exchange-system/) identifies the Generation 2 bottom loader. The [Quantum Machines / QDevil drawing, p. 3](https://quantummicrowave.com/wp-content/uploads/2025/12/QCage-Configurations-Catalog.pdf#page=3) supplies the QCage.24 geometry for the 78 mm insert.

The [model](fridges.py) pairs this option with the conventional LD450, not the LD450sl side wiring ports. Cart proportions, clamp linkages, contact layout and 449 mm lift are estimates. Cart travel follows a straight guide; powered lift and gate motion represent automatic exchange.

## Robot workcells

The dual Panda reuses [MuJoCo Menagerie’s Panda](https://github.com/google-deepmind/mujoco_menagerie/tree/eea4c7431b63da8278b0ff31638e0b0e941cec0e/franka_emika_panda) under [Apache 2.0](../robotics/workcells/PANDA_LICENSE). See the [file manifest](../robotics/workcells/PANDA_SOURCE.json) and [project credits](../THIRD_PARTY.md) for the existing arm, gripper and rendering assets. The [floor stands and camera placements](robots.py) are benchmark configurations, not part of the instrument specifications.
