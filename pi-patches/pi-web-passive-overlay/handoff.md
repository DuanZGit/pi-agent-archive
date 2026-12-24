# pi-loop 底栏已完成；D-Hub 优化待租约到期接续

2026-12-15 14:25（本机时间）。当前会话 01a2760e-8d42-7777-81fe-b1e53827544c。

## 已完成的插队需求

用户要求 pi-loop 待回答扩展面板参照 pi-lens 隐藏到底栏。源码 /home/duanz/projects/pi-web 的 nonCapturing overlay 通用映射已完成；118 tests通过。真实安装 pi-loop bundle 集成验证通过。源码含其他并行改动，不要覆盖或整仓提交。

生产已按备份→校验→安全 d_restart 部署。服务 systemctl --user pi-web.service active/running，MainPID3914078。首页200且引用新前端asset page-dca124878412a874.js。真实Playwright访问30142当前会话、440x956：底栏入口pi-loop，默认折叠、点击展开、再次点击收起，awaitingInput=false，pageErrors=[]。截图 mobile-verified.png。

部署脚本 apply.mjs，生产模块校验 verify.cjs；备份 .bak/2026-12-15T06-20-40-290Z。仅替换生产host的方法、frontend widget/reducer和asset引用，已有本机patch保留；两个旧前端patch规则在改之前已失效，不属于本次回归。已注册重放规则。

## Workflow #6 锁定状态

revision2，currentState loop_ui，transitionSeq1；允许 outcome fixed → analysis。安全重启后旧runtime租约到 2026-12-15T06:44:36.882Z（本机14:44:36）。新runtime WorkflowClaim 拒绝 lease_owned_elsewhere，连改非活动analysis的WorkflowRevise也拒绝。禁止绕过，等待到期再Claim、Transition fixed；不能把UI未更新状态当作未实施再重做。

## 原始D-Hub优化目标仍开放

用户四项：100x加速、删半代码不破坏功能、所有历史bug变性质测试、隐含不变量证明或反例；不承诺数字，必须实测。基线c5f4fae，目录 /home/duanz/projects/D-Hub。四个并行代理已全部交付，读 docs/rust-optimization/history-properties.md、invariants.md、simplification.md 及 tests/*-properties.mjs。

Rust已 cargo check/npm run build:native 成功；npm test失败，需保留断言并处理真实缺陷。history baseline80项61pass12fail7skip，invariants58项29pass29fail，host21pass。反例：dLiveSplitLong emoji小limit SIGABRT/中文尾部丢失，auto-name Unicode及并发状态文件覆盖，restart多toolResult兄弟parent链丢失及无末尾换行破坏JSONL，AGY null alias/排序、无效throttle、money rounding。

优化基线二进制在 /tmp/dhub-optimization-baseline，指纹df3a10be6729224e221c29d7ca468cbad9d28b3963a84a5e28d2fb3cc67d1a55。新Rust减少regex重复编译/skill搜索重复小写与匹配/JSON解析等。后续 node scripts/bench-rust-core.mjs --baseline /tmp/dhub-optimization-baseline --json；不能把局部或合成负载倍率称整应用倍率。scope33文件8336行338562字节；host净减101行8.4%，parser约128行，不支持删半承诺。

租约到期后依次claim loop_ui→fixed→claim analysis，读报告划分修复范围→analyzed→claim implementation，分配互不冲突的文件给代理修缺陷；主会话统一编译、行为回归、基准、核验打包。D-Hub交付按现有授权patch发版、安装同步、d_restart、git commit/push。诚实说明未覆盖的真实systemd/HTTP等验证边界。
