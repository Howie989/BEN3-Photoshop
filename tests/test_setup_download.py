import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('setup_local',Path(__file__).resolve().parents[1]/'backend'/'setup_local.py')
setup=importlib.util.module_from_spec(spec);spec.loader.exec_module(setup)

class Response(io.BytesIO):
    def __init__(self,data,status=200):
        super().__init__(data);self.status=status;self.headers={'Content-Length':str(len(data))}

class DownloadTests(unittest.TestCase):
    def test_existing_complete_file_does_not_access_network(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(setup.urllib.request,'urlopen') as fetch, contextlib.redirect_stdout(io.StringIO()):
            file=Path(temp)/'ben3.pth';file.write_bytes(b'complete')
            setup.download('https://example.invalid/model',file,8,part_tag='modelscope')
            fetch.assert_not_called();self.assertEqual(file.read_bytes(),b'complete')
    def test_switching_source_never_combines_partial_files(self):
        with tempfile.TemporaryDirectory() as temp, contextlib.redirect_stdout(io.StringIO()):
            file=Path(temp)/'ben3.pth'
            old=file.with_suffix('.pth.modelscope.part');old.write_bytes(b'old-source')
            with patch.object(setup.urllib.request,'urlopen',return_value=Response(b'new-source')) as fetch:
                setup.download('https://example.invalid/model',file,10,part_tag='huggingface')
            self.assertEqual(file.read_bytes(),b'new-source');self.assertEqual(old.read_bytes(),b'old-source')
            self.assertFalse(fetch.call_args.args[0].has_header('Range'))
    def test_server_ignoring_range_replaces_instead_of_appending(self):
        with tempfile.TemporaryDirectory() as temp, contextlib.redirect_stdout(io.StringIO()):
            file=Path(temp)/'ben3.pth';file.with_suffix('.pth.modelscope.part').write_bytes(b'partial')
            with patch.object(setup.urllib.request,'urlopen',return_value=Response(b'full-download',200)):
                setup.download('https://example.invalid/model',file,10,part_tag='modelscope')
            self.assertEqual(file.read_bytes(),b'full-download')

if __name__=='__main__':unittest.main()
