"""Run with standard Windows Python. No network or inference-package installation."""
import importlib.util
from pathlib import Path
import tempfile

spec=importlib.util.spec_from_file_location('bootstrap',Path(__file__).resolve().parents[1]/'backend'/'bootstrap_runtime.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
module.validate_base_python()
with tempfile.TemporaryDirectory(prefix='BEN3 环境实测 ') as temp:
    module.ROOT=Path(temp)
    broken=module.ROOT/'.venv'
    broken.mkdir()
    (broken/'pyvenv.cfg').write_text('home = old-Inkscape\n')
    (broken/'bin').mkdir()
    (broken/'bin'/'old-marker.txt').write_text('preserve')
    python=module.create_environment(broken)
    backups=list(module.ROOT.glob('.venv.incompatible-*'))
    assert len(backups)==1 and (backups[0]/'bin'/'old-marker.txt').read_text()=='preserve'
    assert python.is_file()
    module.create_environment(broken)
    assert len(list(module.ROOT.glob('.venv.incompatible-*')))==1
print('PASS: real Windows venv + pip, broken MSYS-layout backup, Unicode/spaces path, repeat setup; no network.')
