<p align="center">
  <img src="./icon.png" width="112" alt="环间便签图标">
</p>

<h1 align="center">环间便签</h1>

<p align="center">一款运行在 Amazfit Zepp OS 圆形屏手表上的本地便签与提醒应用，支持拼音输入、分类管理、定时提醒与阅读模式。</p>

<p align="center">
  <a href="#功能概览">功能</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#使用说明">使用</a> ·
  <a href="#开发与构建">开发</a> ·
  <a href="./LICENSE">MIT License</a>
</p>

> [!NOTE]
> 当前版本：`v2.0.0` · App ID：`1121556` · 适用于 Zepp OS 3.0 及以上运行环境。

## 功能概览

### 便签管理

- 默认展示便签列表，按创建时间倒序排列，显示标题、内容预览和时间。
- 支持按「全部 / 置顶 / 重要」筛选；置顶与重要标记可在便签详情中切换。
- 支持新建、编辑、删除便签；删除前会弹出二次确认，避免误删。
- 支持按分类归档便签，分类列表可查看各分类下的便签数量。

### 拼音输入

- 内置拼音字典，支持中文拼音输入与候选字选择。
- 候选字支持左右翻页，常用字优先排列在前。
- 键盘采用 QWERTY 布局，提供删除、空格、换行、数字符号切换与中英文切换。
- 输入区按圆形屏实际弦宽逐行排版，超过 4 行自动分页，避免内容被屏幕边缘裁切。

### 提醒与闹钟

- 支持为便签设置「指定日期 + 时间」的一次性提醒，到点显示便签标题并震动。
- 提醒设置页提供上下无限滚动的轮盘选择小时与分钟，并支持前后调整日期。
- 提供 1 分钟 / 5 分钟 / 10 分钟 / 15 分钟 / 30 分钟 / 1 小时 / 2 小时 / 4 小时快捷时间选项。
- 提醒触发时震动五组，每组五下短震，组间停顿；点击「知道了」或「延后 5 分钟」可立即停止。
- 通过 Zepp OS 系统 `@zos/alarm` 注册提醒，即使应用未运行也能到点唤醒。

### 阅读与统计

- 提供阅读模式，将便签正文按可调字号与行距全屏展示，适合长文本浏览。
- 自动统计便签总数、分类分布与提醒数量，便于掌握笔记整体情况。
- 表冠按旋转方向直接翻页或滚动；带方向实体键的设备可用 `UP/DOWN` 键完成同样导航。

## 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/home.jpg" alt="主页" width="100%"><br>
      <sub><b>主页</b><br>便签列表、筛选与底部导航</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/editor.jpg" alt="编辑" width="100%"><br>
      <sub><b>编辑</b><br>拼音候选、QWERTY 键盘与分页输入</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/reminder-setup.jpg" alt="设置提醒" width="100%"><br>
      <sub><b>设置提醒</b><br>轮盘选时、日期调整与快捷时间</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/alarm.jpg" alt="提醒触发" width="100%"><br>
      <sub><b>提醒触发</b><br>到点弹窗、标题显示与震动提醒</sub>
    </td>
  </tr>
</table>

## 支持设备

`app.json` 当前声明支持以下圆形屏 Amazfit 设备：

| 系列 | 分辨率目标 | 输入方式 |
| --- | ---: | --- |
| Amazfit Balance | 480 × 480 | 表冠 / 触摸 / 方向键（如设备提供） |
| Amazfit T-Rex 3 | 480 × 480 | 触摸 / 方向键（如设备提供） |
| Amazfit T-Rex 3 Pro | 480 × 480 | 触摸 / 方向键（如设备提供） |
| Amazfit Cheetah Pro | 480 × 480 | 表冠 / 触摸 / 方向键（如设备提供） |
| Amazfit GTR 4 | 466 × 466 | 表冠 / 触摸 / 方向键（如设备提供） |
| Amazfit Active 2 | 466 × 466 | 表冠 / 触摸 / 方向键（如设备提供） |

> [!TIP]
> 表冠处理遵循 Zepp OS 的 `KEY_HOME + 非零 degree` 事件规则：仅按旋转方向响应，不累加阈值；表冠按下不会触发翻页。无表冠的设备自动回退到 `UP/DOWN` 方向键。

## 使用说明

### 创建便签

1. 打开应用进入主页。
2. 点击右上角「新建」按钮进入编辑器。
3. 使用拼音键盘输入内容，可在候选字区左右翻页选择汉字。
4. 点击「完成」保存便签，自动返回主页并刷新列表。

### 设置提醒

1. 在便签详情页点击「提醒」进入设置提醒页。
2. 通过上下滑动轮盘选择小时与分钟，点击「前一天 / 后一天」调整日期。
3. 点击「设置此时间」确认，或直接选择下方快捷时间选项。
4. 到点后手表会弹出提醒界面并震动，点击「知道了」关闭，或「延后 5 分钟」稍后再提醒。

### 阅读与分类

1. 在主页点击便签进入详情，可切换置顶 / 重要标记或进入阅读模式。
2. 点击底部「分类」查看各分类下的便签数量。
3. 点击底部「搜索」按关键词查找便签。
4. 点击底部「设置」进入设置页，可清空所有数据（需二次确认）或查看关于。

> [!WARNING]
> 清空所有数据操作不可恢复，执行前会弹出确认弹窗，请谨慎操作。

## 开发与构建

### 前置条件

- Node.js（建议使用当前维护中的 LTS 版本）
- Zepp OS 开发环境
- 可访问的 npm 镜像

### 安装依赖

```bash
npm install
```

### 构建安装包

```bash
npm run build
```

构建产物会生成在 `dist/` 目录。Windows 下也可直接运行：

```bat
build.cmd
```

### 启动 Zeus 预览

```bash
npm run preview
```

Windows 下也可直接运行：

```bat
preview.cmd
```

## 项目结构

```text
app.js                 # 手表端入口、提醒唤醒处理与闹钟生命周期
app-side/index.js      # 手机端配套逻辑（预留）
page/home.js           # 主页：便签列表、筛选与底部导航
page/editor.js         # 编辑器：拼音输入、QWERTY 键盘与分页排版
page/detail.js         # 便签详情：置顶 / 重要标记与提醒入口
page/reminder.js       # 设置提醒：轮盘选时、日期调整与快捷时间
page/alarm.js          # 提醒触发页：弹窗、震动与延后
page/alarm-list.js     # 提醒列表：查看与管理已设置提醒
page/reader.js         # 阅读模式：全屏正文浏览
page/category.js       # 分类统计：各分类便签数量
page/search.js         # 搜索：按关键词查找便签
page/stats.js          # 统计：便签总数与分布
page/settings.js       # 设置：清空数据与关于入口
page/about.js          # 关于：应用信息与开源仓库二维码
setting/index.js       # Zepp App 应用设置页
utils/ui.js            # 表冠与方向键的共享输入纯逻辑（onNavCrownOrKey）
utils/pinyin.js        # 拼音字典
utils/storage.js       # 本地存储层
utils/constants.js     # 主题与常量
utils/time.js          # 时间格式化
utils/display.js       # 屏幕常亮与唤醒设置
docs/images/           # README 界面截图
```

## 验证

```bash
npm run build
```

构建过程会编译全部目标页面和设备资源，并通过 `manifest.json` 校验 6 个 target 共 22 个 `deviceSource` 全部生成对应的 `.zpk` 安装包。

## 开源协议

本项目采用 [MIT License](./LICENSE) 开源。你可以在保留版权与许可声明的前提下使用、修改、分发或商用本项目。
