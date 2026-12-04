# MeloX 本地音乐

独立本地音乐源插件。通过 MeloX 的「设置 → 扩展 → 音乐源插件」导入，在支持 `localMedia` 的宿主中搜索、按专辑与歌手分类浏览、播放已扫描歌曲、读取缓存歌词、管理本地收藏与歌单，并支持触发设备扫描及歌曲指纹匹配识曲。文件访问授权与媒体读取由宿主隔离处理，插件没有网络权限。

执行 `node build.mjs` 生成 `dist/melox-local-0.2.0.0.melox-plugin`，执行 `node --test` 验证接口契约。插件源码采用 GPL-3.0-only，打包脚本许可见 `BUILD-SCRIPT-LICENSE`。
