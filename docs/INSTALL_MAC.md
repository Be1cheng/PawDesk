# 在 Mac 上安装 PawDesk

**中文** | [English](#english)

PawDesk 是免费开源的个人项目，没有购买苹果的付费开发者签名，所以 macOS 第一次打开时会拦一下。照着下面做，几分钟就能让小猫跟着你打字。下载的文件可以用 Release 页面上的 `SHA256SUMS.txt` 核对。

> Mac 版目前是预览版，还没有在真机上完整测试。遇到问题欢迎在 [Issues](https://github.com/Be1cheng/PawDesk/issues) 里告诉我们。

## 1. 选对安装包

点屏幕左上角的 苹果菜单 →「关于本机」：

- 显示「芯片 Apple M…」或「芯片 Apple A…」：下载 `PawDesk-x.y.z-mac-apple-silicon.dmg`
- 显示「处理器 Intel…」：下载 `PawDesk-x.y.z-mac-intel.dmg`

v1.4.0 预览版的文件名分别使用 `arm64` 和 `x64`。

`.zip` 文件是给更新用的，不需要下载。

## 2. 安装

1. 双击下载好的 dmg。
2. 把 PawDesk 拖进「应用程序」文件夹。
3. 请从「应用程序」里打开 PawDesk，不要直接在 dmg 窗口或「下载」文件夹里运行，否则之后的授权可能不生效。

## 3. 第一次打开

macOS 会提示「Apple 无法验证"PawDesk"是否包含可能危害 Mac 安全或泄漏隐私的恶意软件」。这是因为 PawDesk 没有付费签名，并不代表文件有问题。

**macOS 15（Sequoia）及以后：**

1. 双击 PawDesk，在弹出的提示里点「完成」（不要点「移到废纸篓」）。
2. 打开「系统设置 → 隐私与安全性」，往下翻到「安全性」。
3. 能看到一行「已阻止"PawDesk"以保护 Mac」，点旁边的「仍要打开」。
4. 输入登录密码（或用触控 ID）确认，在再次弹出的提示里点「仍要打开」。

这个按钮在你尝试打开后大约一小时内有效，没看到的话，先再双击一次 PawDesk。

**macOS 12–14：** 在「应用程序」里右键（或按住 Control 点按）PawDesk，选「打开」，在提示里再点「打开」。

以上步骤只需要做一次。

## 4. 允许小猫跟着你打字

从 1.5.0 起，还没授权时 PawDesk 会打开一个「让小猫跟着你打字」的小窗口，列出需要的权限和状态，点「去打开」就能直接跳到对应的设置页；授权后窗口会自己关掉。以后也能从菜单栏菜单的「权限设置」再打开它。下面是具体步骤：

小猫要读到按键才能跟着你打字，这需要你在系统里授权。PawDesk 只记录按键次数，从不保存你按了哪些键，也不联网（除非你自己打开更新检查）。

1. 第一次打开时，系统会弹出「"PawDesk"想使用辅助功能控制这台电脑」，点「打开系统设置」。
   如果没看到这个弹窗：打开「系统设置 → 隐私与安全性 → 辅助功能」。
2. 在列表里打开 PawDesk 的开关（需要输入密码）。如果列表里没有 PawDesk，点下面的「+」，从「应用程序」里选它。
3. 等几秒，小猫就会开始跟着你打字，不用重新打开。
4. 如果打开辅助功能后小猫还是不跟着打字，再到「系统设置 → 隐私与安全性 → 输入监控」里同样打开 PawDesk，然后退出并重新打开它。

## 5. 更新到新版本之后

从 1.5.0 起，PawDesk 每个版本都用同一个签名，更新后授权会保留，一般不用再做什么。

从 1.4.0 升级到 1.5.0 或更新的版本时，签名方式变了，需要**最后再授权一次**；或者以后遇到系统设置里的开关看起来开着、小猫却不跟着打字的情况，这样处理：

1. 打开「系统设置 → 隐私与安全性 → 辅助功能」（以及「输入监控」，如果之前开过）。
2. 选中 PawDesk，点下面的「−」把它删掉。
3. 重新打开 PawDesk，按第 4 步再授权一次。

Mac 版不能自动更新。打开「自动检查更新」后，有新版本时 PawDesk 会帮你打开下载页面。

## 6. 常见问题

- **找不到菜单栏图标**：Mac 版住在屏幕顶部的菜单栏里，不在 Dock。菜单栏图标多的时候，可能被屏幕刘海挡住；直接在小猫身上点右键，也能打开设置面板。
- **在某些程序里小猫一直捂着眼**：在密码框里输入时，macOS 会开启「安全输入」，小猫会捂住眼睛。有些程序会一直开着它，比如开启了「安全键盘输入」的终端、部分密码管理器；切到别的程序后小猫就会放下爪子。
- **快捷键**：`⌘⌥P` 显示或隐藏小猫；复制、粘贴、撤回、保存的小动作认 `⌘` 键。
- **会用终端的用户**：也可以用下面这行命令去掉下载时系统加上的隔离标记，代替第 3 步：
  ```
  xattr -dr com.apple.quarantine /Applications/PawDesk.app
  ```
  这会跳过系统对这个程序的首次检查，请只对从本项目 Release 页面下载、并核对过 SHA256 的文件这样做。

---

<a id="english"></a>

# Installing PawDesk on a Mac

PawDesk is a free, open-source personal project without Apple's paid developer signing, so macOS stops it the first time you open it. The steps below take a few minutes. You can verify downloads with `SHA256SUMS.txt` on the Release page.

> The Mac version is a preview and has not been fully tested on real hardware yet. Please report problems in [Issues](https://github.com/Be1cheng/PawDesk/issues).

## 1. Pick the right file

Apple menu → About This Mac:

- "Chip Apple M…" or "Chip Apple A…": download `PawDesk-x.y.z-mac-apple-silicon.dmg`
- "Processor Intel…": download `PawDesk-x.y.z-mac-intel.dmg`

The v1.4.0 preview uses `arm64` and `x64` in those file names, respectively.

The `.zip` files are for updates; you don't need them.

## 2. Install

1. Double-click the dmg.
2. Drag PawDesk into Applications.
3. Open PawDesk from Applications, not from the dmg window or Downloads; otherwise permissions may not stick.

## 3. Open it the first time

macOS says Apple could not verify "PawDesk" is free of malware. That is because PawDesk has no paid signature, not because the file is harmful.

**macOS 15 (Sequoia) and later:**

1. Double-click PawDesk and click **Done** in the alert (not Move to Trash).
2. Open **System Settings → Privacy & Security** and scroll down to **Security**.
3. Next to "PawDesk was blocked to protect your Mac", click **Open Anyway**.
4. Confirm with your password or Touch ID, then click **Open Anyway** in the next alert.

The button stays for about an hour after you try to open the app; if it is missing, double-click PawDesk once more.

**macOS 12–14:** in Applications, right-click (or Control-click) PawDesk, choose **Open**, then click **Open** in the alert.

You only do this once.

## 4. Let the kitten type along

From 1.5.0 on, when access is missing PawDesk opens a small "Let the kitten type along" window that lists what it needs and the current status; **Open Settings** jumps straight to the right page, and the window closes itself once you allow it. You can reopen it from **Permissions** in the menu bar menu. The steps in detail:

The kitten needs to see your key presses. PawDesk only counts presses, never stores which keys you pressed, and stays offline unless you turn on update checks.

1. On first launch macOS asks to let "PawDesk" control this computer using accessibility features; click **Open System Settings**.
   No prompt? Open **System Settings → Privacy & Security → Accessibility**.
2. Turn on PawDesk (your password is required). If PawDesk is not listed, click **+** and pick it from Applications.
3. Within a few seconds the kitten starts typing along; no restart needed.
4. If it still does not react to typing, also turn on PawDesk under **Privacy & Security → Input Monitoring**, then quit and reopen it.

## 5. After updating to a new version

From 1.5.0 on every version is signed with the same identity, so the permission survives updates and usually nothing is needed.

When you update from 1.4.0 to 1.5.0 or later, the signature changes and you need to **allow PawDesk one last time**; the same steps help whenever the switch looks on but the kitten does not type along:

1. Open **Privacy & Security → Accessibility** (and Input Monitoring if you turned it on).
2. Select PawDesk and click **−** to remove it.
3. Open PawDesk again and grant the permission as in step 4.

The Mac version cannot update itself. With automatic update checks on, PawDesk opens the download page when a new version is out.

## 6. Questions

- **Can't find the menu bar icon**: the Mac version lives in the menu bar, not the Dock. With many menu bar icons it can hide behind the camera notch; right-click the kitten to open the settings panel instead.
- **The kitten keeps covering its eyes in some apps**: macOS turns on Secure Input in password fields and the kitten covers its eyes. Some apps keep it on, such as Terminal with Secure Keyboard Entry or some password managers; switch to another app and the kitten looks again.
- **Shortcuts**: `⌘⌥P` shows or hides the kitten; the copy, paste, undo and save acts follow `⌘`.
- **If you use Terminal**: instead of step 3 you can remove the quarantine flag macOS adds to downloads:
  ```
  xattr -dr com.apple.quarantine /Applications/PawDesk.app
  ```
  This skips the system's first-launch check for this app, so only do it for files downloaded from this project's Release page and checked against SHA256SUMS.txt.
