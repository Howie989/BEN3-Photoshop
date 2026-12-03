"""Real BEN3 inference using only the portable runtime and local checkpoint."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parent.parent
REPORT = ROOT / 'verification.json'

def main():
    began = time.perf_counter()
    print('正在检查随包 Python 和推理依赖…', flush=True)
    import torch
    import torchvision
    import transformers
    import cv2
    from PIL import Image, ImageDraw
    runtime = (ROOT / 'runtime').resolve()
    foreign = []
    for module in list(sys.modules.values()):
        filename = getattr(module, '__file__', None)
        if filename and Path(filename).is_file():
            actual = Path(filename).resolve()
            if not actual.is_relative_to(ROOT.resolve()):
                foreign.append(str(actual))
    if foreign:
        raise RuntimeError('检测到依赖包外部 Python 环境：' + repr(foreign[:5]))
    if not Path(sys.executable).resolve().is_relative_to(runtime):
        raise RuntimeError('请使用随包 runtime/python.exe 运行检查。')
    print('独立环境路径检查通过，开始加载本地模型…', flush=True)
    env = dict(os.environ, HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', PYTHONUTF8='1', PYTHONIOENCODING='utf-8')
    for name in ['PYTHONPATH','PYTHONHOME']:
        env.pop(name, None)
    with tempfile.TemporaryDirectory(prefix='BEN3 离线自检 ') as temp:
        inp, out = Path(temp)/'input.png', Path(temp)/'mask.png'
        image = Image.new('RGB', (256, 320), 'white')
        ImageDraw.Draw(image).ellipse((40,55,215,275),fill=(30,60,140))
        image.save(inp)
        subprocess.run([sys.executable, '-W', 'ignore', str(ROOT/'backend'/'worker.py'), '--source', str(ROOT/'vendor'/'BEN3-main'/'src'), '--model', str(ROOT/'models'/'ben3.pth'), '--input', str(inp), '--output', str(out)], check=True, timeout=900, env=env)
        with Image.open(out) as mask:
            if mask.mode != 'L' or mask.size != (256,320):
                raise RuntimeError('蒙版格式或尺寸不正确。')
    result = {'ok':True,'isolated_runtime':True,'torch':torch.__version__,'torchvision':torchvision.__version__,'transformers':transformers.__version__,'cuda_available':torch.cuda.is_available(),'elapsed_seconds':round(time.perf_counter()-began,1),'scope':'Local BEN3 inference and runtime isolation; Photoshop UI is not covered.'}
    REPORT.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False),flush=True)

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        REPORT.write_text(json.dumps({'ok':False,'error':str(exc)},ensure_ascii=False,indent=2),encoding='utf-8')
        raise
