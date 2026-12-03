"""Download official BEN3 code and weights from the selected provider."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
MODEL_URLS = {
    'modelscope': 'https://modelscope.cn/models/PramaLLC/BEN3/resolve/master/ben3.pth',
    'huggingface': 'https://huggingface.co/PramaLLC/BEN3/resolve/main/ben3.pth',
}

def download(url, destination, minimum, part_tag=None):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and destination.stat().st_size >= minimum:
        print('已存在：' + destination.name, flush=True)
        return
    # Never combine incomplete downloads from different providers/revisions.
    part = destination.with_suffix(destination.suffix + ('.' + part_tag if part_tag else '') + '.part')
    # Respect the user's proxy settings. A failed connection never changes system proxies.
    for attempt in range(3):
        try:
            offset = part.stat().st_size if part.exists() else 0
            headers = {'User-Agent': 'BEN3-Photoshop/0.1'}
            if offset:
                headers['Range'] = f'bytes={offset}-'
            request = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(request, timeout=30) as response:
                append = offset > 0 and response.status == 206
                received = offset if append else 0
                length = int(response.headers.get('Content-Length', '0'))
                expected = received + length if length else 0
                last = 0
                with part.open('ab' if append else 'wb') as handle:
                    while True:
                        chunk = response.read(1024 * 1024)
                        if not chunk:
                            break
                        handle.write(chunk)
                        received += len(chunk)
                        if time.monotonic() - last > 3:
                            total = f' / {expected / 1048576:.0f} MB' if expected else ' MB'
                            print(f'{destination.name}: {received / 1048576:.0f}' + total, flush=True)
                            last = time.monotonic()
                if expected and received != expected:
                    raise RuntimeError('下载中断，稍后重试可续传。')
            if part.stat().st_size < minimum:
                part.unlink(missing_ok=True)
                raise RuntimeError('下载内容过小，不是有效模型或代码。')
            part.replace(destination)
            return
        except Exception:
            if attempt == 2:
                raise
            print('连接失败，正在重试…', flush=True)
    raise RuntimeError('下载失败。')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model-source', choices=sorted(MODEL_URLS), default='modelscope')
    parser.add_argument('--device', choices=['auto','cpu'], default='auto')
    parser.add_argument('--skip-smoke', action='store_true', help='仅供诊断；正常安装必须执行真实模型推理')
    args = parser.parse_args()
    print('1/4 检查已有 Python 依赖（不修改现有环境）', flush=True)
    import torch
    import transformers
    import cv2
    from PIL import Image, ImageDraw
    from packaging.version import Version
    if Version(transformers.__version__) < Version('4.56.0'):
        raise RuntimeError('Transformers 需要 4.56 以上，请选择较新的 Python 环境。')
    if Version(torch.__version__.split('+')[0]) < Version('2.1'):
        raise RuntimeError('PyTorch 需要 2.1 以上。')
    print(f'PyTorch {torch.__version__}; Transformers {transformers.__version__}', flush=True)
    print('2/4 获取官方 BEN3 代码', flush=True)
    vendor = ROOT / 'vendor'
    source = vendor / 'BEN3-main' / 'src'
    if not (source / 'ben3' / '__init__.py').is_file():
        archive = ROOT / 'downloads' / 'BEN3-main.zip'
        download('https://codeload.github.com/PramaLLC/BEN3/zip/refs/heads/main', archive, 10_000)
        with zipfile.ZipFile(archive) as z:
            for item in z.infolist():
                target = (vendor / item.filename).resolve()
                if not target.is_relative_to(vendor.resolve()):
                    raise RuntimeError('代码压缩包含非法路径。')
            z.extractall(vendor)
    if not (source / 'ben3' / '__init__.py').is_file():
        raise RuntimeError('官方代码结构发生变化，请把安装日志交给我检查。')
    print('3/4 模型下载来源：' + args.model_source, flush=True)
    print('模型直链：' + MODEL_URLS[args.model_source], flush=True)
    model = ROOT / 'models' / 'ben3.pth'
    download(MODEL_URLS[args.model_source], model, 100_000_000, part_tag=args.model_source)
    worker = ROOT / 'backend' / 'worker.py'
    config = {'python': sys.executable, 'worker': str(worker), 'source': str(source), 'model': str(model), 'default_device': args.device}
    print('4/4 加载模型并执行真实推理自检', flush=True)
    if not args.skip_smoke:
        with tempfile.TemporaryDirectory(prefix='BEN3-install-') as temp:
            inp, out = Path(temp) / 'input.png', Path(temp) / 'mask.png'
            image = Image.new('RGB', (256, 320), 'white')
            ImageDraw.Draw(image).ellipse((40, 55, 215, 275), fill=(30, 60, 140))
            image.save(inp)
            subprocess.run([sys.executable, str(worker), '--source', str(source), '--model', str(model), '--input', str(inp), '--output', str(out), '--device', args.device], check=True, timeout=900)
            with Image.open(out) as mask:
                if mask.size != (256, 320) or mask.mode != 'L':
                    raise RuntimeError('模型输出尺寸或格式错误。')
    (ROOT / 'extension' / 'config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')
    print('模型准备完成。接下来安装 Photoshop 面板。', flush=True)

if __name__ == '__main__':
    main()
