# 选定之杖 · THE CHOSEN STAFF

一款多人在线协作、以轮值持有者为中心的派对组织工具。

## 功能

- 成员名册、报名/缺席/待定/实际出席统计，以及校验后的权杖轮值和交接历史。
- 活动筹备与归档、成员出席状态、地点排序投票（Borda 计分）、菜单创建与成员投票、活动统计报告。
- 消费记录严格分开「实际付款」和「最终承担」：多人可分别垫付；承担默认按实际出席者均摊，主持人可逐笔调整。系统按两类金额计算应收应付，并记录转账与结清状态。
- JSON 完整备份与恢复，校验格式版本、群组和快照；可导入旧版 v1 备份，新备份使用 v2 并包含活动与账本。
- PWA 安装入口和新版本提示；数据编辑需要在线连接 Supabase。
- 黑白点阵终端视觉与自托管点阵字体，提供多平台 CJK 字体回退并缓存字体子集供离线使用；界面动效支持减少动态效果偏好设置。

身份入口只需输入唯一 ID、不设密码。Supabase Anonymous Auth 会将 ID 绑定到当前浏览器的匿名会话；清除浏览器数据或更换设备后无法找回该 ID。此 ID 不是强身份验证，任何已加入共享空间的成员都能编辑全部共享资料。

## 本地开发

```sh
npm install
npm run dev
```

生产构建与类型检查：

```sh
npm run build
```

## 在线数据与本地缓存

应用通过 Service Worker 缓存前端资源。数据以 Supabase PostgreSQL 中的单份共享 JSON 状态保存，并用 revision 比对避免并发编辑时静默覆盖；IndexedDB 仅作为云端数据的本机缓存。断网或云端不可用时应用只读，恢复连接后可继续编辑。清除浏览器站点数据会删除匿名身份会话，请定期从「设置」导出 JSON 备份。

JSON 备份包含格式版本、群组 ID、快照 ID、前一快照 ID和导出时间，以及成员、交接、活动、投票、消费和结算记录。恢复会校验数据结构与金额分摊，并阻止重复导入；旧 v1 备份按无活动记录兼容导入，不同群组的数据不会覆盖已有群组。

## Supabase 配置

1. 在 Supabase 项目 Authentication 设置中启用 **Anonymous Sign-Ins**。
2. 在 Supabase SQL Editor 执行 [`supabase/schema.sql`](./supabase/schema.sql)，创建 ID 注册、共享状态表、RLS 和原子版本校验函数。
3. 本地开发时复制 `.env.example` 为 `.env.local`，填入项目 URL 和 anon / publishable key：

   ```sh
   npm run dev
   ```

4. GitHub Pages 部署时，在仓库 Settings → Secrets and variables → Actions 中添加 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。工作流只在构建时注入这两个公开客户端配置值。

**绝不可将 Supabase `service_role` key 放入前端或 GitHub Pages 构建变量。** 用户首次连接时，若共享状态表尚无资料，当前浏览器中的数据会成为共享初始数据；建议先从「设置」导出备份，再由准备好的数据设备首次连接。

## GitHub Pages

GitHub Actions 会在推送到 `main` 分支时构建并部署到 Pages。当前构建配置使用仓库路径 `/choosenstaff/`；若仓库名称不同，请同步调整 `vite.config.ts` 中的 Pages base path。

## 数据与权限说明

所有已注册 ID 的匿名会话都可读取和编辑共享空间，不同 ID 目前仅用于绑定浏览器身份，不提供按成员区分的写入权限或敏感信息保护。数据库通过 RLS 禁止客户端直接写表，仅允许调用有版本校验的受控函数；但这不能阻止已加入成员有意修改或删除共享账本。该应用适用于互相信任的小团体。
