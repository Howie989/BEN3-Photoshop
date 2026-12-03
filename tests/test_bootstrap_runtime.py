import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('bootstrap_runtime', Path(__file__).resolve().parents[1]/'backend'/'bootstrap_runtime.py')
bootstrap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bootstrap)

class BootstrapTests(unittest.TestCase):
    def check_plan(self, device, index):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def create(target):
                python = target/'Scripts'/'python.exe'
                python.parent.mkdir(parents=True, exist_ok=True)
                python.touch()
                return python
            with patch.object(bootstrap, 'ROOT', root), patch.object(bootstrap.sys, 'argv', ['bootstrap','--device',device]), patch.object(bootstrap, 'create_environment', side_effect=create), patch.object(bootstrap.subprocess, 'run') as run, contextlib.redirect_stdout(io.StringIO()):
                bootstrap.main()
            commands = [call.args[0] for call in run.call_args_list]
            self.assertEqual(len(commands), 3)
            self.assertTrue(all(Path(c[0]) == root/'.venv'/'Scripts'/'python.exe' for c in commands))
            self.assertIn(index, commands[0])
            self.assertIn('torch==2.8.0', commands[0])
            self.assertIn('https://pypi.org/simple', commands[1])
            self.assertIn('transformers==4.57.3', commands[1])
    def test_cpu_installs_only_into_project_environment(self):
        self.check_plan('cpu','https://download.pytorch.org/whl/cpu')
    def test_cuda_uses_matching_torch_source_and_project_environment(self):
        self.check_plan('cuda','https://download.pytorch.org/whl/cu128')
    def test_msys_python_rejected_before_environment_creation(self):
        with patch.object(bootstrap.sysconfig,'get_default_scheme',return_value='posix_prefix'):
            with self.assertRaisesRegex(RuntimeError,'Inkscape/MSYS2'):
                bootstrap.validate_base_python()
    def test_existing_unrecognized_directory_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);target=root/'.venv';target.mkdir();marker=target/'keep.txt';marker.write_text('keep')
            with patch.object(bootstrap,'ROOT',root):
                with self.assertRaisesRegex(RuntimeError,'不会自动覆盖'):
                    bootstrap.create_environment(target)
            self.assertEqual(marker.read_text(),'keep')

if __name__ == '__main__':
    unittest.main()
