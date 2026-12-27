"""Build the landmark, transit and street models that ship as GLB.

    blender --background --python tools/blender/glb/build.py -- [names...] [--preview DIR]

Without names every model is rebuilt into src/assets/models. These scripts came
from GitHub main and use their own kit.py; ../build.mjs owns the JSON models.
"""

import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import arch  # noqa: E402
import columns  # noqa: E402
import estuary  # noqa: E402
import fittings
import bola
import funicular  # noqa: E402
import harbour  # noqa: E402
import skyline  # noqa: E402
import street  # noqa: E402
import transit  # noqa: E402

arguments = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
preview = None
if "--preview" in arguments:
    at = arguments.index("--preview")
    preview = arguments[at + 1]
    del arguments[at : at + 2]

out = HERE.parent.parent.parent / "src" / "assets" / "models"
out.mkdir(parents=True, exist_ok=True)
builders = {}
for table in (funicular.FUNICULAR, columns.COLUMNS, arch.ARCH, transit.TRANSIT, skyline.SKYLINE, harbour.HARBOUR):
    builders.update(table)
builders["street"] = street.build
builders["fittings"] = fittings.build
builders["bola"] = bola.build
builders["estuary"] = estuary.build
for name in arguments or builders:
    builders[name](name, str(out), preview)
