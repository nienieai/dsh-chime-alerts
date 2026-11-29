## 这个 PR 做了什么

<!-- 一两句话：改了什么、为什么改。 -->

## 自检

- [ ] **base 选的是 `dev`**（不是 `main`；`main` 只接收发版合并）
- [ ] 这次改动是单一目的，文档与行为分开提
- [ ] 改了 `lib/client.js` / `lib/client.web.js`：已**重启 DSH Host**验证（只刷新页面不够）
- [ ] 改了 `lib/host.js`：已 `npm run body` 重建 `dynamic/host.body.js` 并重启验证
- [ ] 改的是用户可见行为：已在 `CHANGELOG.md` 的未发布版本下补一条
- [ ] 说明跑了哪些检查（`npm run check`、`tools/test-client.mjs` / `test-client-web.mjs` / `test-host.mjs` 中的哪些；没跑请写原因）
