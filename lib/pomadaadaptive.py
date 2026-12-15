# -*- coding: utf-8 -*-
"""Finding Revit's 'Generic Model Adaptive' family template, for buttons that build a small adaptive family."""

import os
import re

from pyrevit import forms, script
from Autodesk.Revit.DB import BasicFileInfo


def template_version(path):
    """Revit version the template was saved in (e.g. 2025), or None if it cannot be read."""
    try:
        return int(str(BasicFileInfo.Extract(path).Format))
    except Exception:
        pass
    m = re.search(r"RVT (20\d\d)", path, re.IGNORECASE)     # C:\ProgramData\Autodesk\RVT 2025\...
    return int(m.group(1)) if m else None


def opens_here(app, path):
    """True if this Revit can open the template (it exists and is not from a later Revit)."""
    if not path or not os.path.isfile(path):
        return False
    version = template_version(path)
    return version is None or version <= int(app.VersionNumber)


def find_adaptive_template(app, config, title):
    """Revit's 'Generic Model Adaptive' template (any language), remembered per Revit version in the button's
    config. The pyRevit config is shared by all Revit versions, so each version keeps its own path.
    Asks for the file when none is found; None when the user cancels."""
    option = "adaptive_template_" + str(app.VersionNumber)
    saved = str(config.get_option(option, "") or "")
    if opens_here(app, saved):
        return saved
    found = []
    root = app.FamilyTemplatePath or ""
    for base in (root, os.path.dirname(root.rstrip("\\/"))):
        if not base or not os.path.isdir(base):
            continue
        for folder, _, files in os.walk(base):
            for f in files:
                low = f.lower()
                if low.endswith(".rft") and "adaptiv" in low and "pattern" not in low and "muster" not in low:
                    found.append(os.path.join(folder, f))
        found = [p for p in found if opens_here(app, p)]
        if found:
            break
    found.sort(key=lambda p: (0 if "metric" in os.path.basename(p).lower() else 1, len(p)))
    path = found[0] if found else forms.pick_file(file_ext="rft", title="Choose the 'Generic Model Adaptive' "
                                                                         "family template for Revit {}"
                                                                         .format(app.VersionNumber))
    if path and not opens_here(app, path):
        forms.alert(u"This template was saved in Revit {} and cannot be opened in Revit {}:\n{}"
                    .format(template_version(path), app.VersionNumber, path), title=title)
        return None
    if path:
        try:
            config.set_option(option, path)
            script.save_config()
        except Exception:
            pass
    return path
