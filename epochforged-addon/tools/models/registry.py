"""Every model built by the add-on: name -> (builder, bones hidden in previews, preview pose)."""
from . import davinci, dragon, edison, electric, inventions, lindwyrm

MODELS = {
    "davinci": (davinci.build, davinci.HIDDEN, None),
    "edison": (edison.build, edison.HIDDEN, None),
    "red_dragon": (dragon.build, dragon.HIDDEN, None),
    "lindwyrm": (lindwyrm.build, lindwyrm.HIDDEN, None),
    "sovereign_coil": (lindwyrm.build_coil, set(), None),
    "mech_lion": (inventions.build_lion, {"lilies"}, None),
    "armored_chariot": (inventions.build_chariot, set(), None),
    "giant_crossbow": (inventions.build_crossbow, set(), None),
    "organ_gun": (inventions.build_organ, set(), None),
    "blueprint": (inventions.build_blueprint, set(), None),
    "great_gear": (inventions.build_great_gear, set(), None),
    "generator": (electric.build_generator, set(), None),
    "electric_chair": (electric.build_chair, set(), None),
    "prop_bulb": (electric.build_prop_bulb, set(), None),
    "prop_gear": (electric.build_prop_gear, set(), None),
    "prop_cannonball": (electric.build_prop_cannonball, set(), None),
    "prop_bolt": (electric.build_prop_bolt, set(), None),
    "prop_spear": (electric.build_prop_spear, set(), None),
    "prop_meteor": (electric.build_prop_meteor, set(), None),
}
