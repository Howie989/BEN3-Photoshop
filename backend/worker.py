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

def normalize_mask(mask, size):
    from PIL import Image
    if not isinstance(mask, Image.Image):
        raise TypeError('BEN3 返回了不支持的蒙版类型，请检查官方代码版本。')
    mask = mask.convert('L')
    if mask.size != size:
        mask = mask.resize(size, Image.Resampling.LANCZOS)
    return mask

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', required=True)
    parser.add_argument('--model', required=True)
    parser.add_argument('--input')
    parser.add_argument('--output')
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
        from PIL import Image
        from ben3 import BEN3
    device = 'cuda' if args.device == 'auto' and torch.cuda.is_available() else 'cpu'
    if args.check:
        emit(ok=True, message=f'环境就绪 · {device.upper()}\nPyTorch {torch.__version__}\nTransformers {transformers.__version__}\n模型已下载 · 无需启动 ComfyUI')
        return
    if not args.input or not args.output:
        raise ValueError('缺少输入或输出路径。')
    started = time.perf_counter()
    emit(status=f'加载 BEN3 · {device.upper()}…')
    with contextlib.redirect_stdout(sys.stderr):
        model = BEN3(str(model_path), device=device)
    with Image.open(args.input) as raw:
        image = prepare_image(raw)
    emit(status='正在抠图，处理完成后自动释放显存…')
    with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
        foreground, mask = model.inference(image)
    mask = normalize_mask(mask, image.size)
    destination = Path(args.output)
    temp = destination.with_suffix('.part.png')
    try:
        mask.save(temp, format='PNG')
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)
    del model, foreground
    gc.collect()
    if device == 'cuda':
        torch.cuda.empty_cache()
    emit(ok=True, device=device.upper(), seconds=round(time.perf_counter()-started, 1))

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
