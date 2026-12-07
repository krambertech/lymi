"""Builds fsrs.apkg: two presets carrying FSRS weights, as Anki stores them after it optimizes.

Run from this directory: uv run --python 3.12 --with anki==26.9 python fsrs.py
"""

import os
import tempfile

from anki.collection import Collection, ExportAnkiPackageOptions

HERE = os.path.dirname(os.path.abspath(__file__))

FSRS6 = [0.15, 1.1, 2.0, 11.0, 6.5, 0.6, 2.8, 0.01, 1.5, 0.15, 1.0, 1.9, 0.1, 0.3, 2.3, 0.23, 2.9, 0.5, 0.65, 0.07, 0.25]
FSRS5 = [0.4, 1.2, 3.1, 15.7, 7.2, 0.53, 1.46, 0.0046, 1.55, 0.12, 1.01, 1.93, 0.11, 0.3, 2.27, 0.25, 2.98, 0.52, 0.66]


def main():
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(os.path.join(tmp, "collection.anki2"))
        col.set_config("fsrs", True)
        default = col.decks.get_config(1)
        default["fsrsParams6"] = FSRS6
        col.decks.update_config(default)
        older = col.decks.add_config_returning_id("Older")
        preset = col.decks.get_config(older)
        preset["fsrsParams5"] = FSRS5
        col.decks.update_config(preset)
        deck = col.decks.id("Italiano")
        italiano = col.decks.get(deck)
        italiano["conf"] = older
        col.decks.save(italiano)
        note = col.new_note(col.models.by_name("Basic"))
        note["Front"] = "gatto"
        note["Back"] = "cat"
        col.add_note(note, deck)
        other = col.new_note(col.models.by_name("Basic"))
        other["Front"] = "cane"
        other["Back"] = "dog"
        col.add_note(other, col.decks.id("Default"))
        col.export_anki_package(
            out_path=os.path.join(HERE, "fsrs.apkg"),
            options=ExportAnkiPackageOptions(
                with_scheduling=True, with_deck_configs=True, with_media=False, legacy=False
            ),
            limit=None,
        )
        col.close()


if __name__ == "__main__":
    main()
