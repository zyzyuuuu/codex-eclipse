# Codex 日蚀

一段原创的 Windows Codex 启动动画，1080p、60 帧/秒，约 10 秒。龙娘睁眼后，镜头拉远到悬浮全景。光轨扫过镜头，视角绕过她身侧和背后，回到正面跟进伸掌动作。掌心黑洞逐渐吞没镜头，真正的 Codex 窗口随后从圆形视界中出现。

![转身片段预览](art/preview.gif)

[查看完整 60 帧片头 MP4](https://github.com/zyzyuuuu/codex-eclipse/raw/refs/heads/main/eclipse-intro.mp4)

## 下载和运行

1. 从 [Releases](https://github.com/zyzyuuuu/codex-eclipse/releases/latest) 下载 Windows x64 ZIP，完整解压到固定目录。
2. 双击 **CodexEclipse.exe**。按 **Esc** 可以跳过片头。
3. 想从桌面启动时，给 **CodexEclipse.exe** 创建一个快捷方式。

启动器需要 64 位 Windows 10 或 11、.NET Framework 4.8、系统媒体组件，以及通过 Windows 应用包安装的 Codex 桌面客户端。只想看片头时，可以直接播放 **eclipse-intro.mp4**。

启动器通过 Windows DWM 把真实窗口接进片尾的圆形视界。它从独立入口运行，使用现有的 Codex 安装。

## 从源码构建

在仓库根目录用 PowerShell 运行下面的命令。

~~~powershell
.\build.ps1
~~~

编译依赖 Windows 自带的 .NET Framework C# 编译器。生成的 **CodexEclipse.exe** 与仓库里的 **eclipse-intro.mp4** 放在一起即可运行。

## 重新渲染片头

片头使用新生成的角色和背景图、GLSL 动画和合成音效。镜头时间点按参考分镜重新编排，睁眼和伸掌采用配准的关键图。转身使用八角度重建出的三维轮廓。镜头连续绕拍，深度网格将原画投到三维表面。转场光效和场景由本项目渲染。动作与镜头节奏参考 [小苏外设的抖音作品](https://www.douyin.com/video/7705810552765218186)。图像生成提示词在 [art/prompts.txt](art/prompts.txt)，画面和音效的实现都在 [source](source)。

使用 Python 3.12、支持 OpenGL 3.3 的显卡和 FFmpeg。先准备一个没有成片的工作副本，以便保留仓库自带的视频。下例在工作副本的根目录运行。

~~~powershell
python -m pip install -r .\source\requirements-render.txt
python .\source\render_eclipse.py --work "X:\你的工作目录" --ffmpeg "X:\工具\ffmpeg.exe"
~~~

工作目录须预先创建。渲染器把音轨写进工作目录，并把成片写入项目根目录。带上 **--review** 可只导出分镜预览，适合调动画和光效。
