# -*- coding: utf-8 -*-
"""Loads the C# DLL of a button (bin/net48 for Revit 2021-2024, bin/net8.0-windows for Revit 2025 and newer)."""

import os

import clr
clr.AddReference("System")
import System

from pyrevit import forms


def load(folder, name, classes, revit_version, title):
    """The C# classes by name, from <folder>/bin/<framework>/<name>.dll (their namespace is <name>).
    The DLL is loaded from its bytes, so the file is never locked and can be rebuilt while Revit runs; the loaded
    copy is used again until the file changes."""
    tfm = "net8.0-windows" if int(revit_version) >= 2025 else "net48"
    dll = os.path.join(folder, "bin", tfm, name + ".dll")
    if not os.path.isfile(dll):
        forms.alert("The DLL is missing:\n{}\n\nRun {}\\build.ps1.".format(dll, name), title=title, exitscript=True)
    key = "PomadaTools.{}.Assembly".format(name)
    stamp = "{}|{}".format(dll, System.IO.File.GetLastWriteTimeUtc(dll).Ticks)
    cached = System.AppDomain.CurrentDomain.GetData(key)
    if cached is not None and cached[0] == stamp:
        asm = cached[1]
    else:
        asm = System.Reflection.Assembly.Load(System.IO.File.ReadAllBytes(dll))
        System.AppDomain.CurrentDomain.SetData(key, System.Array[System.Object]([stamp, asm]))
    # take the types from this exact assembly (clr.AddReference would merge every copy loaded this session)
    return dict((c, clr.GetPythonType(asm.GetType("{}.{}".format(name, c), True))) for c in classes)
