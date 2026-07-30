# MotionDNA 视频风格实验室

一个可运行的“参考视频风格学习 → 镜头拆解 → 风格 DNA → 提示词生成 → 全新视频生成”MVP。默认中文，未配置外部模型密钥时自动使用 Mock Adapter，完整流程不会报错。

## 架构

- `app/`：Next.js + TypeScript 产品界面与 Route Handlers
- `db/`：D1/SQLite 数据模型，保存项目、参考视频、镜头、风格 DNA、提示词版本和生成任务
- `lib/video-model-adapter.ts`：统一视频模型适配器接口及 Mock 实现
- `worker/`：Cloudflare Worker 入口
- R2 `VIDEOS`：原始视频、缩略图和生成结果
- FFmpeg / OpenCV / FastAPI 分析工作器通过 `ANALYSIS_WORKER_URL` 接入；当前发布版以 Mock 分析管线保障端到端演示

### 视频分析管线

1. FFmpeg 统一格式、读取元数据、抽帧、提取波形
2. 镜头边界检测切分 Shot
3. 光流、特征点与单应性估计相机运动
4. 多模态视觉模型理解构图、光影与色彩
5. 音频模块估计 BPM、能量和卡点
6. LLM 将可计算结果与语义分析合成为风格 DNA 与独立可执行提示词

## 本地启动

```bash
npm install
cp .env.example .env.local
npm run dev
```

打开终端显示的本地地址。构建与测试：

```bash
npm run build
npm test
```

数据库结构修改后生成迁移：

```bash
npm run db:generate
```

## 环境变量

复制 `.env.example` 后按需配置。所有模型密钥均为可选；空值会进入 Mock 模式。

- `KLING_API_KEY`
- `GOOGLE_VEO_API_KEY`
- `RUNWAY_API_KEY`
- `VISION_MODEL_API_KEY`
- `LLM_API_KEY`
- `ANALYSIS_WORKER_URL`

## 模型适配

实现 `VideoModelAdapter` 即可接入厂商。业务层只调用：

- `textToVideo`
- `imageToVideo`
- `startEndFrameVideo`
- `extendVideo`
- `getTaskStatus`
- `cancelTask`
- `downloadResult`

适配器必须声明能力边界，并把厂商状态映射为统一的 `queued / processing / succeeded / failed / cancelled`。

## 合规边界

系统只提取镜头语言、构图、景深、光影、色彩、节奏和转场等抽象风格。人物身份、面部、商品、品牌、字幕、对白、音乐、故事和受保护角色必须重构。项目不提供逐帧克隆、去水印、冒充原作者或真人身份复刻功能。
