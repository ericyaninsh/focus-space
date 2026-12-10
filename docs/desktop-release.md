# Focus Space 1.3.0 desktop testing release

These packages bundle Electron and run offline. They share the existing Focus Space timer, Simplified Chinese and English interface, history, insights and local JSON backup format. Windows adds system tray controls and a per-user installer. The installed web app remains the simplest choice for most users.

## Install in English

- **Web app, recommended**. Open [Focus Space](https://ericyaninsh.github.io/focus-space/) and go to **Settings → Data & privacy → Install Focus Space**. Chrome and Edge can install the app from their browser menus. In Safari on macOS Sonoma or later, choose **File → Add to Dock**. Safari's installed app stores data separately from Safari. Export and restore a JSON backup to transfer history if needed.
- **macOS testing build**. Choose arm64 for Apple silicon or x64 for Intel. Check the ZIP's SHA-256 against its accompanying checksum file, extract the ZIP and move **Focus Space.app** to Applications. Back up your history and quit your current Focus Space before replacing it. The test app is ad-hoc signed and lacks Apple notarisation. macOS may stop it at first launch.
- **Windows x64 testing build**. Check the installer against its accompanying SHA-256 file, then run it and start **Focus Space** from Start. Installation is per-user and needs no Node.js. The installer and app are unsigned, so SmartScreen may warn or block installation. Keep default security settings. If the OS blocks the package, use the web app.

On Windows, the tray keeps a timer running after the window closes when the tray and background setting are both enabled. The tray menu includes Quit. Enable OS notifications to receive a completion alert. App alerts require the desktop app to be running.

The Windows setup wizard uses English when the build's Inno Setup installation lacks Simplified Chinese messages. The Focus Space app itself supports both languages.

## 中文安装说明

- **网页应用，推荐**。打开 [Focus Space](https://ericyaninsh.github.io/focus-space/)，进入「设置 → 数据与隐私 → 安装 Focus Space」。Chrome 和 Edge 也可从浏览器菜单安装。macOS Sonoma 或更新版本的 Safari 可选「文件 → 添加到程序坞」。Safari 安装后的应用有独立数据空间，可通过 JSON 备份迁移记录。
- **macOS 测试版**。Apple 芯片选 arm64，Intel 芯片选 x64。核对 ZIP 的 SHA-256 后解压，将 **Focus Space.app** 移入「应用程序」。要替换旧版，请先备份并退出旧版。测试版采用临时签名，未经 Apple 公证，系统可能阻止首次启动。
- **Windows x64 测试版**。核对安装程序的 SHA-256 后运行，再从「开始」菜单打开 Focus Space。安装在当前用户下，无需 Node.js。安装文件未签名，SmartScreen 可能警告或阻止。保留系统安全设置。如安装受阻，请使用网页应用。

在 Windows 中，同时启用系统托盘和「关闭窗口后继续计时」即可在后台计时。可从托盘菜单退出。计时结束通知需要在系统设置中允许，完全退出后无法发送。

如果构建环境缺少简体中文安装向导语言包，Windows 安装向导会显示英文。安装后的 Focus Space 仍可在中文和英文之间切换。

## Maintainer checklist

1. Bump the version in both npm manifests, update these notes, run the unit and browser suites and review the changes on `main`.
2. From the repository's Actions tab, run **Prepare desktop testing release** on `main`. The workflow uses the public repository's standard runners. It creates a draft with a versioned tag and uploads the packages and SHA-256 files to the draft.
3. Review the runner logs. On a physical Apple silicon Mac, Intel Mac and Windows x64 device, check installation prompts, real Chinese IME candidate selection, focus and break notifications, tray controls, floating timer and reboot persistence. Check Chrome and Edge installation on both operating systems and Safari Add to Dock on macOS. A package build and automated smoke test do not verify these interactions.
4. Once the owner approves the reviewed packages, publish the draft as a pre-release for testers. Add website download links only after verifying that the public packages are available. An existing release must never be overwritten.
5. Roll back the website by reverting the source commit on `main`. To roll back a desktop install, exit Focus Space, reinstall the previous package and keep the user data directory. Test backup compatibility before reverting across a data format change.

Locally, run `npm ci` and `npm run build:desktop`. A Mac can set `FOCUS_SPACE_ARCH=arm64` or `x64`. On Windows x64, build the folder first, then compile `desktop/windows.iss` with Inno Setup 6 using `AppVersion` and the absolute `SourceDir` build parameters. macOS data is under `~/Library/Application Support/Focus Space/`; Windows data is under `%APPDATA%\Focus Space\`. Treat backups as private files.
