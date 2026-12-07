# TavTale

TavTale 在手机本机运行 SillyTavern。Android 打开后自动启动内嵌的 Node.js，酒馆就绪后进入 WebView。角色、聊天和 API 配置保存在 App 私有目录中。Android 随包提供 Pocket Tavern 3.4.0；在酒馆的扩展管理中可关闭它并刷新页面。

Android 正式版通过官网提供 arm64 签名 APK，沿用原包名和发布签名，支持覆盖安装。iPhone 的现有公开测试构建通过 TestFlight 分发。两端发布操作见 [Mobile 发布流程](docs/releasing.md)。

- [Android 宿主与本机构建](spike/android-node-runtime/README.md)
- [iOS 宿主与本机构建](spike/ios-node-runtime/README.md)
- [Android 验收记录](docs/android-node-runtime.md)
- [iOS 验收记录](docs/ios-node-runtime.md)
- [第三方组件与许可证](THIRD_PARTY_NOTICES.md)
