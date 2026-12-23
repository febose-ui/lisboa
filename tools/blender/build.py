"""Build LISBOA's 3D models.

    blender --background --python tools/blender/build.py -- [names...] [--preview DIR]

Without names every model is rebuilt into src/assets/models.
"""

import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import arch  # noqa: E402
import belem  # noqa: E402
import cars  # noqa: E402
import columns  # noqa: E402
import funicular  # noqa: E402
import harbour  # noqa: E402
import monuments  # noqa: E402
import people  # noqa: E402
import pombaline  # noqa: E402
import street  # noqa: E402
import skyline  # noqa: E402
import transit  # noqa: E402
import trees  # noqa: E402

arguments = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
preview = None
if "--preview" in arguments:
    at = arguments.index("--preview")
    preview = arguments[at + 1]
    del arguments[at : at + 2]

out = HERE.parent.parent / "src" / "assets" / "models"
out.mkdir(parents=True, exist_ok=True)
builders = {name: cars.build for name in cars.VEHICLES}
builders.update(people.PEOPLE)
builders.update(funicular.FUNICULAR)
builders.update(monuments.MONUMENTS)
builders.update(columns.COLUMNS)
builders.update(pombaline.POMBALINE)
builders.update(arch.ARCH)
builders.update(belem.BELEM)
builders.update(transit.TRANSIT)
builders.update(skyline.SKYLINE)
builders.update(harbour.HARBOUR)
builders["street"] = street.build
builders["trees"] = trees.build
for name in arguments or builders:
    builders[name](name, str(out), preview)
