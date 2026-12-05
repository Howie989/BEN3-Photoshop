"""One request per process. The OS releases CUDA resources when the process exits."""
import argparse
import contextlib
import gc
import json
import os
from pathlib import Path
import sys
import time
import traceback

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')

os.environ.setdefault('HF_HUB_OFFLINE', '1')
os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')

def emit(**data):
    print(json.dumps(data, ensure_ascii=False), flush=True)

def prepare_image(image):
    from PIL import Image
    rgba = image.convert('RGBA')
    white = Image.new('RGBA', rgba.size, (255, 255, 255, 255))
    return Image.alpha_composite(white, rgba).convert('RGB')


def load_input(file, expected_size=None):
    from PIL import Image
    with Image.open(file) as raw:
        if expected_size is not None and raw.size != expected_size:
            actual = f'{raw.width} × {raw.height}'
            expected = f'{expected_size[0]} × {expected_size[1]}'
            raise ValueError(f'导出像素尺寸异常：实际 {actual}，预期 {expected}。未写入蒙版。')
        if raw.convert('RGBA').getchannel('A').getextrema()[1] == 0:
            raise ValueError('选中的图层导出后完全透明，请检查图层内容和蒙版。')
        return prepare_image(raw)


def normalize_mask(mask, size):
    from PIL import Image
    if not isinstance(mask, Image.Image):
        raise TypeError('BEN3 返回了不支持的蒙版类型，请检查官方代码版本。')
    mask = mask.convert('L')
    if mask.size != size:
        mask = mask.resize(size, Image.Resampling.LANCZOS)
    return mask


class FlatMaskError(ValueError):
    pass


def mask_range(mask):
    low, high = mask.getextrema()
    if low == high:
        detail = {0: '全黑，未检测到前景', 255: '全白，未分离出背景'}.get(low, f'像素均为 {low}')
        raise FlatMaskError(f'BEN3 未得到有效抠图蒙版（{detail}）。')
    return low, high


def infer_mask(model_class, torch, checkpoint, image, canvas, device, use_fp16):
    from PIL import Image
    with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
        model = model_class(str(checkpoint), device=device, use_fp16=use_fp16)
        _, mask = model.inference(image)
    if not isinstance(mask, Image.Image) or mask.size != image.size:
        raise RuntimeError(f'BEN3 返回的蒙版与推理输入尺寸不一致（输入 {image.size}，蒙版 {getattr(mask, "size", None)}）。')
    mask = normalize_mask(mask, canvas)
    return mask, mask_range(mask)


def infer_with_fallback(model_class, torch, checkpoint, image, canvas, device):
    failures = []
    use_fp16 = device == 'cuda'
    while True:
        label = ('CUDA FP16' if use_fp16 else 'CUDA FP32') if device == 'cuda' else 'CPU'
        emit(status=f'正在抠图 · {label}…')
        try:
            mask, extrema = infer_mask(model_class, torch, checkpoint, image, canvas, device, use_fp16)
            return mask, extrema, device.upper(), label, failures
        except FlatMaskError as exc:
            if device == 'cpu':
                if not failures:
                    raise
                raise ValueError(f'已尝试 {" → ".join(failures)} → CPU。{exc}') from exc
            reason = str(exc)
            next_device, next_fp16 = ('cuda', False) if use_fp16 else ('cpu', False)
        except RuntimeError as exc:
            reason = str(exc)
            gpu_error = isinstance(exc, torch.cuda.OutOfMemoryError) or any(
                key in reason.lower() for key in ('out of memory', 'cuda', 'cudnn', 'cublas', 'cusolver')
            )
            if device != 'cuda' or not gpu_error:
                if failures:
                    raise RuntimeError(f'已尝试 {" → ".join(failures)} → {label}。{reason}') from exc
                raise
            next_device, next_fp16 = 'cpu', False

        print(f'BEN3 {label}: {reason}', file=sys.stderr, flush=True)
        failures.append(label)
        # The failed attempt is out of scope before releasing its CUDA allocations.
        gc.collect()
        try:
            torch.cuda.empty_cache()
        except RuntimeError:
            pass
        emit(status='显卡结果无效，正在用全精度重试…' if next_device == 'cuda'
             else '显卡未能完成抠图，正在自动切换为 CPU…')
        device, use_fp16 = next_device, next_fp16


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', required=True)
    parser.add_argument('--model', required=True)
    parser.add_argument('--input')
    parser.add_argument('--output')
    parser.add_argument('--input-size', nargs=2, type=int, metavar=('WIDTH', 'HEIGHT'))
    parser.add_argument('--canvas-size', nargs=2, type=int, metavar=('WIDTH', 'HEIGHT'))
    parser.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    source = Path(args.source)
    if not (source / 'ben3' / '__init__.py').is_file():
        raise RuntimeError('未找到 BEN3 官方代码，请重新运行安装.cmd。')
    model_path = Path(args.model)
    if not model_path.is_file() or model_path.stat().st_size < 100_000_000:
        raise RuntimeError('模型未完整下载，请重新运行安装.cmd。')
    sys.path.insert(0, str(source))
    emit(status='检查本地运行环境…')
    with contextlib.redirect_stdout(sys.stderr):
        import torch
        import transformers
        from ben3 import BEN3
    device = 'cuda' if args.device == 'auto' and torch.cuda.is_available() else 'cpu'
    if args.check:
        emit(ok=True, message=f'环境就绪 · {device.upper()}\nPyTorch {torch.__version__}\nTransformers {transformers.__version__}\n模型已下载 · 无需启动 ComfyUI')
        return
    if not args.input or not args.output:
        raise ValueError('缺少输入或输出路径。')
    image = load_input(args.input, tuple(args.input_size) if args.input_size else None)
    canvas = tuple(args.canvas_size) if args.canvas_size else image.size
    if min(canvas) <= 0:
        raise ValueError('原画布尺寸无效。')
    started = time.perf_counter()
    mask, extremes, used_device, precision, failures = infer_with_fallback(
        BEN3, torch, model_path, image, canvas, device
    )
    destination = Path(args.output)
    temp = destination.with_suffix('.part.png')
    try:
        mask.save(temp, format='PNG')
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)
    emit(ok=True, device=used_device, precision=precision, fallback_from=failures,
         seconds=round(time.perf_counter()-started, 1), mask_size=list(mask.size), mask_range=list(extremes))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        message = str(exc)
        if 'out of memory' in message.lower():
            message = '显存不足。请在面板中选择 CPU，或关闭占用显存的软件后重试。'
        emit(ok=False, error=message)
        sys.exit(1)
