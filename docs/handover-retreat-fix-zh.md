# 交接：自拉取后的改动（撤退后冻结问题）

分支：`wip/retreat-fix`（基于 `main` = f7acc33）。另一台电脑继续处理时：
`git fetch origin && git checkout wip/retreat-fix`。

## 现状
- 问题：战斗胜利后正常；战斗撤退后不再闪退，但地图点击失效、战斗音乐不停。根因仍未定位。
- 目前的撤退处理是绕过（`HideStaleCombatWindow`、`DropStaleWindows`、`DropStaleIn`、`UnlinkChild`，位于 `h4/src/resolution.cpp`），不是根因修复。
- 已排除：批量拷贝（memcpy/memmove/memset）写入战斗对象；撤退路径下 combat 窗口只隐藏、析构不执行。
- 下一步：继续追踪撤退结算分支中哪一条路径跳过了窗口拆除。候选：`f_0071FA90`（gen_095.cpp:16302）、`f_00720530`、`f_007202B0`、`f_008CF650`/`f_008CF850`/`f_008CFB80`/`f_00721D80`/`f_00721F70`。

## 自拉取以来的改动（ReHoMM4 仓库）
- 已删除诊断代码（`DiagRingDump`、`DiagWatchBattleObject`、`DiagDumpRing` 及其调用，位于 `h4/src/resolution.cpp`）。
- 25 个文件有实质改动，全部为 LF 行尾（与 HEAD 一致）：CHANGELOG.md、assets/icon/icon.sh、h4/lifter.manifest、h4/src/app_ui/{native.h,ui.cpp,ui.h}、h4/src/install/zip.{cpp,h}、h4/src/main.cpp、h4/src/menu_button{.h,_android.cpp,_drawn.cpp}、h4/src/random_map_ui.{cpp,h}、h4/src/resolution.cpp、h4/ui_text/zh.json、platforms/android（build.gradle、AndroidManifest.xml、HeroesActivity.java、SaveSync.java、gradle.properties、package.sh）、platforms/env.sh、tools/lift.sh、tools/prepare-x86recomp.sh。
- 新增：docs/map-editor-plan-zh.md、tools/guest_class.py、tools/guest_dis.py、tools/patch_combat_ui.py。
- 之前 272 个仅 CRLF 差异的文件已恢复为 HEAD（无实质改动）。

## x86recomp（third_party，不在仓库内）
- 新补丁：`patches/x86recomp-zzzzzzzzzzzzzzzz-local-runtime.patch`（26 个文件，含 ansi.cpp/h、guest_alloc、user32_window、dinput8、user32_input、kernel32 系列、lifter 修改、CMake 修改）。
- 已删除诊断（`lifted.h` 的 Wr 钩子与 DiagFnEntry/DiagStore、`vcruntime.cpp` 的 diag::Bulk、`gpu_device.cpp` 注释）。`lifted.h` 的 Dev aid 声明（g_trace_va、DbgDump、GuestRangeOk、g_last_fault_*）保留。
- 信号回溯补丁 `x86recomp-zzzzzzzzzzzzzzz-signal-backtrace.patch` 是崩溃诊断，未提交，已从工作树撤回。
- 验证：`prepare-x86recomp.sh` 的链（h4 + 所有补丁，不含信号补丁）加上新补丁，结果与工作树一致。

## 另一台电脑上需要做的
1. `git checkout wip/retreat-fix`，运行 `tools/prepare-x86recomp.sh` 重新暂存 x86recomp（仓库不含 h4/generated，需要重新提升）。
2. `tools/lift.sh` 重新生成 h4/generated；生成代码不再包含诊断调用。
3. `platforms/android/package.sh` 构建并安装；用 `H4_TRACE` 方式复现撤退。
