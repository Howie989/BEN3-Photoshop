"""Install inference dependencies into this project's .venv, never into system Python."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import sysconfig
import struct
import time
import venv

ROOT = Path(__file__).resolve().parent.parent

def run(arguments):
    print('执行：' + subprocess.list2cmdline([str(a) for a in arguments]), flush=True)
    subprocess.run([str(a) for a in arguments], check=True)

def validate_base_python():
    if sys.platform != 'win32' or sysconfig.get_default_scheme() != 'nt':
        raise RuntimeError('需要 python.org 标准 Windows Python；Inkscape/MSYS2 的 posix_prefix Python 不能用于创建本项目环境。')
    if struct.calcsize('P') != 8 or not (3,10) <= sys.version_info[:2] <= (3,13):
        raise RuntimeError('自动配置需要 Python 3.10–3.13（64位）。')

def create_environment(target):
    target = Path(target).resolve()
    if target.parent != ROOT.resolve() or target.name != '.venv':
        raise RuntimeError('专用环境路径必须是项目内 .venv。')
    python = target / 'Scripts' / 'python.exe'
    if target.exists():
        config = target / 'pyvenv.cfg'
        if not config.is_file():
            raise RuntimeError('.venv 不是可识别的虚拟环境，请重命名该目录后重试，不会自动覆盖其内容。')
        compatible = False
        if python.is_file():
            try:
                check = subprocess.run([str(python),'-c','import sys;print(str(sys.version_info[0])+"."+str(sys.version_info[1]))'],capture_output=True,text=True,timeout=20)
                compatible = check.returncode == 0 and check.stdout.strip() == f'{sys.version_info[0]}.{sys.version_info[1]}'
            except (OSError,subprocess.TimeoutExpired):
                pass
        if not compatible:
            backup = target.with_name('.venv.incompatible-' + str(time.time_ns()))
            print('保留并移开旧的无效环境：' + str(backup), flush=True)
            target.rename(backup)
    venv.EnvBuilder(with_pip=True).create(target)
    if not python.is_file():
        raise RuntimeError('标准 Windows Python 未生成 Scripts/python.exe；请检查目录写入权限。')
    # A directory alone is insufficient: verify the interpreter and pip actually run.
    subprocess.run([str(python),'-c','import sys,pip;assert sys.prefix != sys.base_prefix'],check=True,timeout=60)
    return python

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--device', choices=['auto','cpu','cuda'], default='auto')
    parser.add_argument('--prepare-only', action='store_true', help='仅创建并验证环境，不联网安装依赖')
    args = parser.parse_args()
    validate_base_python()
    target = ROOT / '.venv'
    print('创建/复用本项目专用环境：' + str(target), flush=True)
    python = create_environment(target)
    if args.prepare_only:
        print('虚拟环境和 pip 验证通过（未安装推理依赖）。', flush=True)
        return
    device = args.device
    if device == 'auto':
        device = 'cpu'
        smi = shutil.which('nvidia-smi')
        if smi:
            try:
                result = subprocess.run([smi,'--query-gpu=name','--format=csv,noheader'], capture_output=True, timeout=15)
                if result.returncode == 0 and result.stdout.strip():
                    device = 'cuda'
            except (OSError, subprocess.TimeoutExpired):
                pass
    index = 'https://download.pytorch.org/whl/' + ('cu128' if device == 'cuda' else 'cpu')
    pip = [python,'-m','pip','--disable-pip-version-check']
    print('安装 PyTorch（' + device.upper() + '），首次下载可能较大，请等待…', flush=True)
    run(pip + ['install','--retries','3','--timeout','60','torch==2.8.0','torchvision==0.23.0','--index-url',index])
    print('安装其余推理依赖（PyPI 官方源）…', flush=True)
    run(pip + ['install','--retries','3','--timeout','60','--index-url','https://pypi.org/simple',
        'transformers==4.57.3','huggingface-hub>=0.34,<1','numpy>=1.26,<3',
        'Pillow>=10,<13','opencv-python-headless>=4.10,<5','packaging'])
    run([python,'-W','ignore','-c','import torch, transformers, cv2, PIL, huggingface_hub; from transformers import DINOv3ViTConfig, DINOv3ViTModel; print("BEN3 runtime OK")'])
    print('专用环境配置完成：' + str(python), flush=True)

if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    main()
