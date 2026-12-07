# TavTale

TavTale 是由 25小厨 提供技术支持的移动酒馆。iOS 和 Android 客户端都在 App 内运行原版 SillyTavern，
并由 GitHub Actions 构建；发布链路把 Android APK 放到 Cloudflare R2，把 iOS
构建上传 TestFlight，再由官网提供 Android 下载和 TestFlight 公开入口。Android 正式版可独立发布，沿用当前 iOS 公测记录。

打开 App 后，iOS 和 Android 会自动启动内嵌的 Node.js 运行时。酒馆服务在
`127.0.0.1:8123` 就绪后，App 直接显示原版 SillyTavern 页面。角色、聊天和 API
配置保存在 App 私有的 `chef25-data/` 目录中。

两端随包提供社区扩展 [Pocket Tavern 3.4.0](https://github.com/brabro1/SillyTavern-PocketTavern/releases/tag/v3.4.0)。
手机竖屏使用底部导航。iPhone 上没有打开对话时，「聊天」首页直接显示会话列表。
重复点「聊天」会停留在列表，退出具体对话也会回到这里。
设置首页的搜索入口与下方卡片对齐，点按区域至少 46 CSS 像素高。
iPhone 的设置搜索弹窗贴在键盘上方，切换键盘时输入光标随搜索框移动。扩展随 App 构建更新，首次构建需要联网获取锁定版本；
手机打开酒馆时从本机加载界面。可在酒馆的扩展管理中关闭 Pocket Tavern 并刷新页面，恢复原版界面。

iPhone 上可以在 Pocket Tavern 的「设置」页底部，或原版界面的「用户设置」中，点按「TavTale 隐私政策」用浏览器查看数据处理说明。

在酒馆内打开「用户设置 → 帐户 → 危险操作」可以找到「重置设置」和「重置一切」。
「重置一切」会删除当前酒馆用户目录中的角色、聊天和 API 配置。它要求输入酒馆服务端
控制台打印的验证码，手机界面上看不到该验证码。根目录的 `config.yaml` 和 WebView
的 Cookie、缓存会保留。

两个 spike 都直接运行原版 SillyTavern `server.js`，没有迁移 Desktop，也没有重写 Node
后端：

- [iOS Node runtime](spike/ios-node-runtime/README.md)：Node.js 24.5.0 已在 iPhone
  15 真机完成 UI、Custom API 流式回复、聊天持久化和短时前后台恢复；见
  [iOS 可行性记录](docs/ios-node-runtime.md)。
- [Android Node runtime](spike/android-node-runtime/README.md)：Node.js 24.5.0 已在
  Android 16 arm64 模拟器完成 UI、Custom API 流式回复、聊天持久化和 30 秒前后台恢复；
  见 [Android 可行性记录](docs/android-node-runtime.md)。

发布流水线升级并锁定 Node.js `24.22.1` mobile runtime。它承接上一轮 Node.js
`24.5.0` 的可行性结果，但仍需在合并前通过新的 GitHub Actions 和真机复验。
Android 构建会校验 APK ZIP 与全部 native `PT_LOAD` 段的 16 KB 页对齐。

Desktop 的端口编辑、ZIP 导入导出和更新功能尚未移植到这个移动可行性版本。
iOS 和 Android 的启动页与桌面图标采用靛蓝底（`#334CB0`）和霜白色（`#F1F3FF`）的 [TavTale 双 T 标记](spike/assets/tavtale-mark.svg)。
启动背景沿用 Pocket 深色主题的底色（`#0E0F12`），底部署名为「由 25小厨 提供技术支持。」。
更换图形后，运行 `spike/assets/generate-icons.sh` 生成两端资源。
长期移动后台、实体 Android 设备、全部插件/供应商兼容和产品级包体优化仍未验证。
发布、签名、TestFlight 和 Cloudflare 配置见
[Mobile 发布流程](docs/releasing.md)。
