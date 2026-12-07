# BEN3 Photoshop

Windows Photoshop 本地抠图面板：使用公开版 BEN3 输出可编辑蒙版，不需要启动 ComfyUI，不上传产品图片。

**当前版本：0.1.11 测试版。** 第三方集成项目，与 Adobe、Prama LLC 无隶属关系。BEN3 模型由 Prama LLC 开发，本项目提供 Photoshop 工作流集成。

## 功能

- 读取选中的产品图层，调用本机 BEN3。
- 输出“抠图图层＋蒙版 → 灰色纯色填充层 → 隐藏原图”的结构。
- 自动选中结果蒙版、重置前景/背景色、切换画笔，方便继续修边。
- 蒙版修边包含平滑、边缘偏移和羽化，默认在一键抠图输出时依次应用。「复制图层并修边」会在原图层上方生成副本，将修改应用到副本的蒙版，并隐藏原图层。可切换可见性对比。参数按原画布像素计算，正值扩展、负值收缩。羽化可设回 0。两种操作均可一步撤销。
- 蒙版修边的默认值为平滑 2 px、羽化 0.5 px、边缘偏移 0 px。
- 每次任务使用独立推理进程，结束后退出并释放所占显存。
- 提供 Hugging Face / ModelScope 两个模型下载入口；已有模型会直接复用。
- 保留原始像素，通过副本蒙版显示结果。

## 系统要求

面板配有“帽子＋透明棋盘格”专用图标，包含普通和高分屏尺寸。

- Windows 64 位；CEP 12 面板声明最低 PS 25.12（2024 的后期版本），包含 Photoshop 2025（26.x）和 2026（27.x）。主要开发环境为 Photoshop 2026；2025 的完整抠图流程仍需在目标电脑验收。
- 已有可用 Python＋PyTorch 环境可直接复用；否则需要标准的 64 位 Python 3.10–3.13，安装器会在项目 `.venv` 内自动安装推理依赖。也可以将独立运行环境放在 `runtime/python.exe`。
- NVIDIA GPU 为可选项；CUDA 是否可用取决于驱动与 PyTorch 安装。无可用 CUDA 时采用 CPU；显存不足也可在面板选择 CPU。
- 自动模式先用 CUDA FP16。输出单一灰度时用 CUDA FP32 重试，两次都无有效结果或遇到显存、CUDA 运行错误时自动使用 CPU。面板会显示实际使用的设备与精度。
- 支持 RGB、8/16 位文档，单个产品图层；剪贴组合建议先转为智能对象。

## 安装

这是**源码下载版**，不包含模型或数 GB 的 CUDA/Python 运行环境。安装好标准 64 位 Python 3.10–3.13（勾选 Add Python to PATH）后，选择一个入口。没有推理依赖时会自动创建项目专用环境，不修改系统 Python 或其他软件的依赖：

| 脚本 | 模型来源 |
| --- | --- |
| `安装-ModelScope.cmd` | ModelScope |
| `安装-HuggingFace.cmd` | Hugging Face |
| `安装.cmd` | 默认 ModelScope |

如果安装器未自动识别环境，可在 PowerShell 指定：

```powershell
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -PythonPath "你的Python路径\python.exe" -ModelSource modelscope
```

首次配置依赖需联网访问 PyTorch 官方源和 PyPI；模型的双源选择只影响权重下载。检测到 NVIDIA 时默认下载 CUDA 12.8 版 PyTorch，否则下载 CPU 版。若需要明确使用 CPU，可追加 `-RuntimeDevice cpu`；GPU 运行仍要求兼容驱动。

基础环境必须采用标准 Windows 的 `nt` 安装布局。Inkscape/MSYS2 自带 Python 即使能导入 `venv` 也不会被选为基础环境。此前创建的无效 `.venv` 会保留为 `.venv.incompatible-*` 后重建，不需要手动删除。指定 CPU 时，安装自检与面板首次打开也会采用 CPU。

安装会下载官方代码及模型，先执行真实推理自检，成功后才复制 Photoshop 面板。完成后重启 PS，在 **窗口 → 扩展功能（旧版）→ BEN3 本地抠图** 打开。

面板支持拖动边框调整宽高，内容高度可在 240–3840 像素范围内调整；状态区随面板伸缩，缩小时可滚动查看内容。停靠在其他面板旁边时，请拖动面板组的分隔线；若受其他面板的最小尺寸限制，可先拖出为浮动面板再调整。已安装用户运行 `更新插件.cmd`，保存文件并重启 Photoshop 后生效，无需重新下载模型。若 PS 保留了旧工作区尺寸，可先关闭面板，再从菜单重新打开。

这是未签名自用 CEP 面板；安装器设置当前用户 `HKCU\Software\Adobe\CSXS.12\PlayerDebugMode=1` 以加载面板，插件面板本身不需要管理员权限；缺少微软 VC++ 系统运行库时，需要允许 Windows 管理员安装确认。不修改全系统脚本执行策略。请保留项目文件夹，移动位置后重新安装以更新路径。

## 模型地址

| 来源 | 页面 | 直链 |
| --- | --- | --- |
| ModelScope | [模型页面](https://modelscope.cn/models/PramaLLC/BEN3) | [ben3.pth](https://modelscope.cn/models/PramaLLC/BEN3/resolve/master/ben3.pth) |
| Hugging Face | [模型页面](https://huggingface.co/PramaLLC/BEN3) | [ben3.pth](https://huggingface.co/PramaLLC/BEN3/resolve/main/ben3.pth) |

手动下载后放入 `models/ben3.pth`。官方代码来源为 [PramaLLC/BEN3](https://github.com/PramaLLC/BEN3)；首次缺少源码时仍需访问 GitHub，模型源选项只切换权重下载地址。

## 验证与限制

- 在 Windows / RTX 4060 Ti 8GB 上完成公开模型的真实推理和独立运行环境验证。
- 离线测试覆盖透明像素处理、蒙版尺寸还原、缺失资源错误、进程取消及图层导出模拟回归。
- v0.1.5 将灰度直接写入图层蒙版，避免依赖由模型输出生成的选区。已有像素蒙版的副本复用该蒙版。写回失败时恢复原文档的历史状态，错误显示 Photoshop 版本和失败阶段。
- v0.1.6 用 PNG 保存等比缩小的推理副本，模型结果还原到原画布。拒绝完全透明的输入及灰度完全一致的模型结果。Photoshop 写回后检查蒙版灰度分布，必要时重试。更新时需一起覆盖 `backend/worker.py` 和面板文件。
- 声明范围覆盖 Photoshop 2025（26.x）和 2026（27.x）。实际版本兼容性请以目标电脑的 `PS自检.jsx` 与真实图片抠图结果为准。
- 公开 BEN3 不包含商业版第二阶段融合网络；模型效果不等同于商业服务演示。
- 多图层同时选择、CMYK、32 位/HDR 和复杂剪贴关系不在首版支持范围。

## 开发检查

```text
python -m unittest discover -s tests -v
node tests/panel_protocol.cjs
node tests/host_export.cjs
```

`PS自检.jsx` 可在 PS 的“文件 → 脚本 → 浏览”运行，使用临时文档验证图层结构，写出 `ps-selftest.txt`。它不测试模型质量。

## 卸载与反馈

双击 `卸载.cmd` 移除当前用户的面板。模型与 Python 环境会保留；共享的 CEP 调试开关也会保留，避免影响其他自用插件。

报告问题时请附 PS 版本、Windows 版本、显卡、报错阶段和截图。分享日志前请自行去除本机用户名、文件路径和产品隐私信息。

## 许可与致谢

本项目自编写集成代码使用 MIT 许可。模型权重、上游代码、Python/PyTorch 等依赖各自遵循原许可，不能把整个运行环境一概视为 MIT。详见 [THIRD_PARTY.md](THIRD_PARTY.md)。

## Windows VC++ 系统运行库

安装器先检测系统 x64 的 msvcp140.dll、vcruntime140.dll、vcruntime140_1.dll 的版本和实际加载能力，再检查 Python。
- 已可用：跳过，不重复安装。
- 缺少/版本过旧：在线版从 [微软官方](https://aka.ms/vc14/vc_redist.x64.exe) 下载完整安装程序，验证 Microsoft Corporation 数字签名与版本后启动安装。
- 安装时 Windows 可能要求管理员确认；取消、失败或仍需重启时停止后续步骤并显示原因。不会绕过 UAC，也不自动重启电脑。
- 安装结束再次检测 DLL，通过才继续配置 Python 和安装模型。

### 离线包维护

GitHub 源码不提交 VC++ 二进制。离线包应附带微软官方完整 x64 安装程序及其适用条款。维护者在联网 Windows 电脑运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\offline\Prepare-OfflinePrerequisites.ps1 -BundleRoot "你的完整离线包解压目录"
```

此命令只下载/验证安装程序并复制安装脚本，不在打包电脑安装 VC++，也不自动重打包 ZIP。完成后重新压缩整个目录。
离线安装入口只使用随包文件，绝不联网回退；缺少 prerequisites/vc_redist.x64.exe 时明确报错。
缓存目录中的几百 KB VC_redist 启动器可能已被移除离线载荷，不能用它代替微软官方完整安装程序。
**此前发布/制作的旧 ZIP 不会因源码更新而自动获得上述文件。**

VC++ 模块已在 Windows PowerShell 5.1 中通过控制流程模拟测试（跳过、安装成功、取消、失败、需要重启），且本机真实 DLL 检测通过。本次未实际安装/更新系统运行库；干净 Windows 上的真实安装仍需确认。
