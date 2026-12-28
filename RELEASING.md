# 发布新版本

同游通过 GitHub Actions 自动打包并发布到 [Releases](https://github.com/zhiyuanffff/tongyou/releases)。维护者只需要更新版本号、推送 `v*` 标签，不需要手动上传文件。

## 发版步骤

1. 在 `main` 上完成改动，并按 README 的「自测」跑一遍：

   ```powershell
   npm run check
   npm test
   npm run test:collab
   ```

2. 更新版本号。推荐用 `npm version`，它会修改 `package.json`，并自动创建提交和 `vX.Y.Z` 标签：

   ```powershell
   npm version patch    # 修 bug：1.0.0 -> 1.0.1
   npm version minor    # 加功能：1.0.0 -> 1.1.0
   npm version major    # 不兼容改动：1.0.0 -> 2.0.0
   ```

   也可以手动修改 `package.json` 的 `version`，提交后执行 `git tag vX.Y.Z`。

3. 推送提交和标签：

   ```powershell
   git push origin main --follow-tags
   ```

4. 打开仓库的 **Actions** 页面，等 `Build and publish release` 运行完成。成功后 **Releases** 页面就会出现新版本。

## 版本规则

- 标签必须是 `v` + `package.json` 里的 `version`（例如 `v1.0.1`）。不一致时工作流会直接失败，不会发布。
- 已发布的标签尽量不要移动；发现问题就修好后再发一个新的 patch 版本。
- 标签推送后，工作流会先跑语法检查和全部自测，通过后才打包、建 Release。

## 每次 Release 包含

| 文件 | 用途 |
| --- | --- |
| `TongYou-vX.Y.Z-win-x64-portable.zip` | **推荐**。Windows x64 免安装包，内置官方 Node.js 运行时（版本见工作流里的 `NODE_RUNTIME_VERSION`）及其 `LICENSE`。解压后双击 `start-room.cmd`，不需要另装 Node.js。 |
| `TongYou-vX.Y.Z.zip` | 轻量源码包，需要本机已装 Node.js 22+。 |
| `SHA256SUMS.txt` | 两个 zip 的 SHA-256 校验和。 |
| `Source code (zip/tar.gz)` | GitHub 自动附带的源码归档。 |

## 运行时与工作流维护

- 运行时版本固定在 `.github/workflows/release.yml` 的 `NODE_RUNTIME_VERSION`，测试步骤的 Node 版本应与它一致。
- 升级运行时版本时，顺便更新 README 里写的内置 Node 版本并实际验证免安装包。
- 免安装包里的 `runtime/` 由工作流注入，不进入 Git 仓库（`.gitignore` 已忽略）。
- 如果工作流只是网络抖动等临时原因失败，可在 Actions 页面 **Re-run jobs**。已存在同一标签的 Release 时，重跑会覆盖上传资产并更新说明。
- 不要把任何 API Key、令牌或真实聊天记录写进仓库、Release 说明或日志。
