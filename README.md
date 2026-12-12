# 选定之杖 · THE CHOSEN STAFF

一款本地优先、离线可用、以轮值持有者为中心的派对组织工具。

## 当前版本

V0.1 提供冒险团成员管理、固定轮值、权杖交接记录、Dashboard，以及 IndexedDB 本地持久化和 JSON 备份恢复。派对、投票、菜单与财务功能尚未纳入此里程碑。

## 本地开发

```sh
npm install
npm run dev
```

生产构建与类型检查：

```sh
npm run build
```

## 离线与数据

应用通过 Service Worker 缓存前端资源，可在首次在线加载后离线打开。成员、群组和交接记录保存在浏览器 IndexedDB 中；清除浏览器站点数据会删除本机记录，请定期从「设置」导出 JSON 备份。

JSON 备份包含格式版本、群组 ID、快照 ID、前一快照 ID和导出时间。恢复仅接受兼容的备份，并阻止重复导入；不同群组的数据不会覆盖已有群组。

## GitHub Pages

GitHub Actions 会在推送到 `main` 分支时构建并部署到 Pages。当前构建配置使用仓库路径 `/choosenstaff/`；若仓库名称不同，请同步调整 `vite.config.ts` 中的 Pages base path。

## 数据与权限说明

V0.1 不提供账号、在线同步或服务端权限验证。成员与轮值数据仅保存在当前浏览器；备份文件可用于设备间手动交接。它适用于可信小团体，不能防止本地数据被修改。
