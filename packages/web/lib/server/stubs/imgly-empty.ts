/**
 * `@imgly/background-removal-node` 是宿主可选安装的 ML 抠图库，不在依赖里。
 * vinext 构建时如果没有安装它，就把它别名到这个空模块：
 * 动态 import 成功但拿不到 removeBackground，会按预期回退到纯色背景泛洪抠图。
 */
export {};
