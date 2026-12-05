import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout, nullcontext
from io import StringIO
from types import SimpleNamespace
from PIL import Image

WORKER = Path(__file__).resolve().parents[1] / 'backend' / 'worker.py'
spec = importlib.util.spec_from_file_location('worker', WORKER)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class WorkerTests(unittest.TestCase):
    def test_transparent_pixels_are_matted_without_changing_opaque_product(self):
        image = Image.new('RGBA', (3, 1))
        image.putdata([(255, 0, 0, 0), (0, 0, 255, 255), (0, 0, 0, 128)])
        prepared = worker.prepare_image(image)
        self.assertEqual(prepared.mode, 'RGB')
        self.assertEqual(list(prepared.getdata()), [(255, 255, 255), (0, 0, 255), (127, 127, 127)])

    def test_mask_restores_nonsquare_document_size_and_keeps_polarity(self):
        mask = Image.new('L', (16, 16), 0)
        for y in range(16):
            for x in range(8, 16):
                mask.putpixel((x, y), 255)
        normalized = worker.normalize_mask(mask, (300, 100))
        self.assertEqual(normalized.size, (300, 100))
        self.assertEqual(normalized.mode, 'L')
        self.assertEqual(normalized.getpixel((0, 50)), 0)
        self.assertEqual(normalized.getpixel((299, 50)), 255)

    def test_unexpected_model_output_fails_instead_of_corrupting_mask(self):
        with self.assertRaises(TypeError):
            worker.normalize_mask(None, (100, 100))

    def test_flat_masks_are_not_reported_as_success(self):
        for value in (0, 128, 255):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, '有效抠图蒙版'):
                worker.mask_range(Image.new('L', (8, 8), value))

    def test_automatic_mode_recovers_from_flat_cuda_masks_and_oom(self):
        class OutOfMemoryError(RuntimeError):
            pass

        torch = SimpleNamespace(inference_mode=nullcontext,
                                cuda=SimpleNamespace(OutOfMemoryError=OutOfMemoryError, empty_cache=lambda: None))
        image = Image.new('RGB', (8, 8))
        for fp32_result, precision, attempts in (
            ('valid', 'CUDA FP32', [('cuda', True), ('cuda', False)]),
            ('flat', 'CPU', [('cuda', True), ('cuda', False), ('cpu', False)]),
            ('oom', 'CPU', [('cuda', True), ('cpu', False)]),
        ):
            with self.subTest(fp32_result=fp32_result), redirect_stdout(StringIO()), redirect_stderr(StringIO()):
                used = []

                class Model:
                    def __init__(self, checkpoint, device, use_fp16):
                        self.mode = (device, use_fp16)
                        used.append(self.mode)

                    def inference(self, image):
                        mask = Image.new('L', image.size, 0)
                        if self.mode == ('cuda', True) and fp32_result == 'oom':
                            raise OutOfMemoryError('CUDA out of memory')
                        if self.mode == ('cpu', False) or (self.mode == ('cuda', False) and fp32_result == 'valid'):
                            mask.paste(255, (4, 0, 8, 8))
                        return None, mask

                mask, extrema, _, used_precision, _ = worker.infer_with_fallback(
                    Model, torch, 'checkpoint.pth', image, (12, 10), 'cuda'
                )
                self.assertEqual(used, attempts)
                self.assertEqual(used_precision, precision)
                self.assertEqual(mask.size, (12, 10))
                self.assertEqual(extrema, (0, 255))

    def test_mismatched_export_is_not_stretched(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'input.png'
            Image.new('RGB', (20, 10), 'white').save(file)
            with self.assertRaisesRegex(ValueError, '实际 20 × 10，预期 20 × 11'):
                worker.load_input(file, (20, 11))

    def test_missing_assets_produce_machine_readable_failure(self):
        with tempfile.TemporaryDirectory(prefix='BEN3 中文 空格 ') as temp:
            result = subprocess.run([sys.executable, str(WORKER), '--check', '--source', temp, '--model', str(Path(temp)/'missing.pth')], capture_output=True, text=True, encoding='utf-8')
        self.assertNotEqual(result.returncode, 0)
        import json
        message = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertFalse(message['ok'])
        self.assertIn('官方代码', message['error'])

if __name__ == '__main__':
    unittest.main()
