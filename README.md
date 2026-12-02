# MeloX 本地音乐

独立试用插件。通过 MeloX 的「设置 → 音乐源插件」导入，并在支持 `localMedia` 的宿主中搜索和播放已扫描的歌曲，读取已缓存的歌词和管理本地收藏。扫描、文件访问授权与媒体读取由宿主处理。插件没有网络权限。

执行 `node build.mjs` 生成 `dist/melox-local-0.1.3.0.melox-plugin`，执行 `node --test` 验证接口契约。插件源码采用 GPL-3.0-only，打包脚本许可见 `BUILD-SCRIPT-LICENSE`。

歌单功能复用已有本地歌单，支持浏览、编辑和排序。
