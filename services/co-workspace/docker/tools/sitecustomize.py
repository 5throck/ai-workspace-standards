"""Module path rule of the tool container. cow-tool sets PYTHONSAFEPATH, so `python -c`, `-m` and
a piped program do not import from the working directory, which earlier calls can write. A program
started from a file still imports its neighbours: this puts the folder of that file back."""
import os
import sys


def _script():
    args = iter(sys.orig_argv[1:])
    for arg in args:
        if arg in ("-W", "-X"):
            next(args, None)
        elif not arg.startswith("-"):
            return arg
        elif arg == "-" or (arg[1] not in "-WX" and ("c" in arg or "m" in arg)):
            return None
    return None


if getattr(sys.flags, "safe_path", False):
    _file = _script()
    if _file and os.path.isfile(_file):
        sys.path.insert(0, os.path.dirname(os.path.realpath(_file)))
