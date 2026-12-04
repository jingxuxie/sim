# Third-party components

See [Advanced instruments: sources and credits](advanced/SOURCES.md) for
the adapted OpenSTM hardware (CC BY-SA 4.0), Cornell scanning SQUID parts
(CC BY 3.0 US) and the instrument drawings and installation references.

- [meshoptimizer 0.25.0](https://github.com/zeux/meshoptimizer), by Arseny
  Kapoulkine, supplies the mesh encoder, decoder and simplifier.
  [MIT license](vendor/meshoptimizer/LICENSE.md).

| Component | Version / source | License in this repository |
| --- | --- | --- |
| MuJoCo | Official `@mujoco/mujoco` 4.0.1, single-thread WebAssembly; https://github.com/google-deepmind/mujoco | [Apache 2.0](vendor/mujoco/LICENSE) |
| Three.js and addons | r160 (0.160.0) | [MIT](vendor/three/THREE-LICENSE.txt) |
| three-gpu-pathtracer | 0.0.23; https://github.com/gkjohnson/three-gpu-pathtracer | [MIT](vendor/pathtracer/three-gpu-pathtracer-LICENSE.txt) |
| three-mesh-bvh | 0.7.4; https://github.com/gkjohnson/three-mesh-bvh | [MIT](vendor/pathtracer/three-mesh-bvh-LICENSE.txt) |
| glslSmartDeNoise | Embedded display denoiser in three-gpu-pathtracer; https://github.com/BrutPitt/glslSmartDeNoise | [BSD 2-Clause](vendor/pathtracer/glslSmartDeNoise-LICENSE.txt) |
| Pyodide | 0.28.3; https://github.com/pyodide/pyodide | [MPL 2.0](vendor/pyodide/LICENSE) |
| NumPy | 2.2.5, official Pyodide wheel | BSD license and bundled notices inside the distributed wheel |
| SciPy | 1.14.1, official Pyodide wheel | BSD license and bundled notices inside the distributed wheel |
| Pillow | 11.3.0, official Pyodide wheel | HPND license and bundled notices inside the distributed wheel |
| OpenBLAS | 0.3.26, official Pyodide archive | BSD license and bundled notices inside the distributed archive |
| CPython | Distributed by Pyodide 0.28.3 | Python Software Foundation license; see `vendor/pyodide/PYTHON-LICENSE.txt` |
| Studio Small 09 environment | Poly Haven, Greg Zaal; https://polyhaven.com/a/studio_small_09 | [CC0 and source](assets/lighting/LICENSE.txt) |
| OpenColorIO generated display shader | 2.3.2; https://github.com/AcademySoftwareFoundation/OpenColorIO | [BSD 3-Clause](assets/color-grade/OpenColorIO-LICENSE.txt) |
| Blender AgX display transform and generated LUTs | Blender 4.2.8 color configuration; AgX Medium High Contrast | [Credits, source provenance and configuration notices](assets/color-grade/NOTICE.txt); [generated asset hashes](assets/color-grade/manifest.json) |
| Panda gripper geometry and inertials | MuJoCo Menagerie, pinned commit `eea4c7431b63da8278b0ff31638e0b0e941cec0e`; https://github.com/google-deepmind/mujoco_menagerie | [Apache 2.0](robotics/PANDA_LICENSE); [source fingerprints](robotics/PANDA_SOURCE.json) |
| Panda arm and hand in robot workcells | [MuJoCo Menagerie at the same revision](https://github.com/google-deepmind/mujoco_menagerie/tree/eea4c7431b63da8278b0ff31638e0b0e941cec0e/franka_emika_panda). Adaptations: gripper servos and contact parameters, inlined collision hulls, CAD shading, materials and bench mount. | [Apache 2.0](robotics/workcells/PANDA_LICENSE); [source fingerprints](robotics/workcells/PANDA_SOURCE.json) |

Additional workcell hardware: MuJoCo Menagerie
[UR5e (BSD)](robotics/workcells/hardware/ur5e.LICENSE),
[I2RT YAM (MIT)](robotics/workcells/hardware/yam.LICENSE),
[I2RT YAM-7 (MIT)](robotics/workcells/hardware/yam7.LICENSE),
[RealMan RM75-B (Apache 2.0)](robotics/workcells/hardware/rm75.LICENSE),
[Sharpa Wave (Apache 2.0)](robotics/workcells/hardware/sharpa.LICENSE)
and Wuji Technology's [Wuji hand (MIT)](robotics/workcells/hardware/wuji.LICENSE).
[Pinned revisions and per-file hashes](robotics/workcells/hardware/SOURCES.json).
Adaptations include lab mounts, actuators, fingertip and link contact surfaces,
viewpoints and mesh conversion. The original licenses accompany the Python package.

The package hashes for Pyodide's libraries are recorded in
`vendor/pyodide/pyodide-lock.json`. The path-tracing dependencies have small
compatibility, local import, ray-intersection tolerance and resource-cleanup changes recorded with upstream
and delivered hashes in [their manifest](vendor/pathtracer/manifest.json).
Other dependencies are unmodified upstream distributions.
The display shader and LUTs are generated assets. Their notice preserves the
AgX authors' credits and distinguishes OpenColorIO's software license from
Blender's historical configuration notice; it does not relabel the entire
Blender distribution under the OpenColorIO license.
Third-party licenses apply to those components independently of the instrument
reconstructions. Product names identify the reference instruments; this project is
not an OEM CAD release or manufacturer-endorsed simulator.

MuJoCo dependency notices for libccd, Qhull, TinyXML-2 and LodePNG are also included
in `vendor/mujoco/*-LICENSE`.
