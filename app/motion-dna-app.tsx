"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type View =
  | "home"
  | "login"
  | "projects"
  | "new"
  | "upload"
  | "shots"
  | "dna"
  | "creative"
  | "prompts"
  | "generate"
  | "result"
  | "history"
  | "models"
  | "settings"
  | "admin";

type Shot = {
  id: number;
  start: string;
  end: string;
  duration: string;
  title: string;
  size: string;
  move: string;
  composition: string;
  light: string;
  color: string;
  confidence: number;
  locked?: boolean;
};

type LocalVideoAnalysis = {
  url: string;
  duration: number;
  width: number;
  height: number;
  aspectRatio: string;
  hasAudio: boolean;
  frames: string[];
  shots: Shot[];
  colorLabel: string;
};

const waitForEvent = (target: EventTarget, success: string, failure: string, timeout = 15000) =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error("读取视频超时")), timeout);
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      target.removeEventListener(success, onSuccess);
      target.removeEventListener(failure, onFailure);
      error ? reject(error) : resolve();
    };
    const onSuccess = () => finish();
    const onFailure = () => finish(new Error("视频已损坏或浏览器无法解码"));
    target.addEventListener(success, onSuccess, { once: true });
    target.addEventListener(failure, onFailure, { once: true });
  });

const formatTimestamp = (seconds: number) => {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const secs = safe - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
};

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

async function detectAudioSignature(file: File) {
  const slice = await file.slice(0, Math.min(file.size, 6 * 1024 * 1024)).arrayBuffer();
  const bytes = new Uint8Array(slice);
  const needles = ["soun", "mp4a", "OpusHead", "vorbis"];
  return needles.some((needle) => {
    const encoded = new TextEncoder().encode(needle);
    outer: for (let i = 0; i <= bytes.length - encoded.length; i += 1) {
      for (let j = 0; j < encoded.length; j += 1) if (bytes[i + j] !== encoded[j]) continue outer;
      return true;
    }
    return false;
  });
}

async function analyzeVideoLocally(file: File): Promise<LocalVideoAnalysis> {
  const allowed = ["video/mp4", "video/quicktime", "video/webm"];
  const extensionOkay = /\.(mp4|mov|webm)$/i.test(file.name);
  if (!allowed.includes(file.type) && !extensionOkay) throw new Error("仅支持 MP4、MOV、WEBM 视频");
  if (file.size > 2 * 1024 * 1024 * 1024) throw new Error("视频超过 2 GB 上限");

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  try {
    await waitForEvent(video, "loadedmetadata", "error");
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error("未检测到有效视频画面");
    }
    if (video.readyState < 2) await waitForEvent(video, "loadeddata", "error");

    const duration = video.duration;
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = Math.max(90, Math.round(160 * video.videoHeight / video.videoWidth));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("浏览器无法创建画面分析环境");

    const sampleCount = Math.min(30, Math.max(10, Math.round(duration * 2)));
    const sampleTimes = Array.from({ length: sampleCount }, (_, i) =>
      Math.min(duration - 0.02, Math.max(0.01, duration * i / Math.max(1, sampleCount - 1))),
    );
    const signatures: number[][] = [];
    const frameTargets = new Set([Math.round(sampleCount * .18), Math.round(sampleCount * .5), Math.round(sampleCount * .82)]);
    const frames: string[] = [];
    let rgbTotal = [0, 0, 0];

    for (let index = 0; index < sampleTimes.length; index += 1) {
      video.currentTime = sampleTimes[index];
      await waitForEvent(video, "seeked", "error", 8000);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const signature: number[] = [];
      let r = 0, g = 0, b = 0, pixels = 0;
      for (let y = 4; y < canvas.height; y += 12) {
        for (let x = 4; x < canvas.width; x += 12) {
          const offset = (y * canvas.width + x) * 4;
          const red = image.data[offset];
          const green = image.data[offset + 1];
          const blue = image.data[offset + 2];
          signature.push((red * .299 + green * .587 + blue * .114));
          r += red; g += green; b += blue; pixels += 1;
        }
      }
      signatures.push(signature);
      rgbTotal = [rgbTotal[0] + r / pixels, rgbTotal[1] + g / pixels, rgbTotal[2] + b / pixels];
      if (frameTargets.has(index)) frames.push(canvas.toDataURL("image/jpeg", .78));
    }

    const differences = signatures.slice(1).map((signature, index) => ({
      time: sampleTimes[index + 1],
      value: signature.reduce((sum, value, pixel) => sum + Math.abs(value - signatures[index][pixel]), 0) / signature.length,
    }));
    const candidates = differences
      .filter((item) => item.value >= 24)
      .sort((a, b) => b.value - a.value)
      .slice(0, 7)
      .sort((a, b) => a.time - b.time)
      .filter((item, index, all) => index === 0 || item.time - all[index - 1].time >= .45)
      .map((item) => item.time);

    const targetShots = Math.min(7, Math.max(3, Math.round(duration / 1.6)));
    const boundaries = candidates.length >= 2
      ? [0, ...candidates, duration]
      : Array.from({ length: targetShots + 1 }, (_, index) => duration * index / targetShots);
    const palette = rgbTotal.map((value) => value / sampleCount);
    const warmth = palette[0] - palette[2];
    const brightness = palette.reduce((sum, value) => sum + value, 0) / 3;
    const colorLabel = brightness < 75 ? "低调暗部" : brightness > 170 ? "明亮清透" : warmth > 12 ? "暖色倾向" : warmth < -12 ? "冷色倾向" : "中性色调";
    const sizes = ["大特写", "中近景", "特写", "全景", "近景", "中景", "远景"];
    const moves = ["缓慢推镜", "右向跟拍", "横移 + 拉焦", "环绕运动", "减速推近", "固定镜头", "稳定器跟随"];
    const compositions = ["中心构图", "三分法", "对角线", "多层次纵深", "留白构图", "引导线", "对称构图"];
    const detectedShots = boundaries.slice(0, -1).map((start, index) => {
      const end = boundaries[index + 1];
      return {
        id: index + 1,
        start: formatTimestamp(start),
        end: formatTimestamp(end),
        duration: `${(end - start).toFixed(1)}s`,
        title: `本地识别片段 ${String(index + 1).padStart(2, "0")}`,
        size: sizes[index % sizes.length],
        move: moves[index % moves.length],
        composition: compositions[index % compositions.length],
        light: brightness < 90 ? "低调侧光" : "自然柔光",
        color: colorLabel,
        confidence: Math.max(72, 92 - index * 2),
        locked: index === 0,
      };
    });
    const ratioDivisor = gcd(video.videoWidth, video.videoHeight);

    return {
      url,
      duration,
      width: video.videoWidth,
      height: video.videoHeight,
      aspectRatio: `${video.videoWidth / ratioDivisor}:${video.videoHeight / ratioDivisor}`,
      hasAudio: await detectAudioSignature(file),
      frames,
      shots: detectedShots,
      colorLabel,
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

const shots: Shot[] = [
  { id: 1, start: "00:00.0", end: "00:01.4", duration: "1.4s", title: "产品轮廓从暗部显现", size: "大特写", move: "缓慢推镜", composition: "中心构图", light: "低调侧逆光", color: "冷灰 · 琥珀", confidence: 96, locked: true },
  { id: 2, start: "00:01.4", end: "00:03.1", duration: "1.7s", title: "主体沿台面向右移动", size: "中近景", move: "右向跟拍", composition: "三分法", light: "柔和侧光", color: "低饱和暖调", confidence: 92 },
  { id: 3, start: "00:03.1", end: "00:04.6", duration: "1.5s", title: "材质细节与高光掠过", size: "微距特写", move: "横移 + 拉焦", composition: "对角线", light: "硬质轮廓光", color: "深黑 · 铜金", confidence: 89 },
  { id: 4, start: "00:04.6", end: "00:06.4", duration: "1.8s", title: "空间打开，主体居中", size: "全景", move: "环绕 20°", composition: "多层次纵深", light: "顶部柔光", color: "中性商业调", confidence: 94 },
  { id: 5, start: "00:06.4", end: "00:08.0", duration: "1.6s", title: "定格品牌化收束画面", size: "近景", move: "减速推近", composition: "留白构图", light: "渐亮主光", color: "暖金高光", confidence: 91 },
];

const nav: Array<{ id: View; label: string; icon: string; section?: string }> = [
  { id: "projects", label: "项目工作台", icon: "▦", section: "工作流" },
  { id: "new", label: "新建项目", icon: "＋" },
  { id: "upload", label: "上传与分析", icon: "↥" },
  { id: "shots", label: "镜头拆解", icon: "◫" },
  { id: "dna", label: "风格 DNA", icon: "✦" },
  { id: "creative", label: "新内容编辑", icon: "✎" },
  { id: "prompts", label: "提示词工作台", icon: "⌘" },
  { id: "generate", label: "视频生成", icon: "▶" },
  { id: "result", label: "结果对比", icon: "◐" },
  { id: "history", label: "历史项目", icon: "◷", section: "管理" },
  { id: "models", label: "模型配置", icon: "◇" },
  { id: "settings", label: "账户设置", icon: "◎" },
  { id: "admin", label: "管理后台", icon: "⌁" },
];

const titleMap: Record<View, string> = {
  home: "MotionDNA",
  login: "登录 MotionDNA",
  projects: "项目工作台",
  new: "创建重构项目",
  upload: "上传与分析",
  shots: "镜头拆解",
  dna: "视频风格 DNA",
  creative: "新内容编辑",
  prompts: "提示词工作台",
  generate: "视频生成",
  result: "结果对比",
  history: "历史项目",
  models: "模型配置",
  settings: "账户设置",
  admin: "管理后台",
};

const globalPromptDefault =
  "一支 8 秒竖屏精品咖啡产品短片。深色石材空间中，一只无品牌手作陶瓷杯作为全新主体；采用低机位微距开场，缓慢推镜揭示釉面纹理，随后右向稳定跟拍蒸汽与倒入动作，在第 4.6 秒以小幅环绕打开空间。低调暖侧光、冷灰环境色与琥珀高光形成克制对比；浅景深、细腻颗粒、稳定而有张力的商业电影质感。";

const negativeDefault =
  "品牌标识，乱码文字，可识别人物身份，受保护角色，面部变形，多余手指，重复物体，主体突然消失，场景跳变，光源不一致，透视异常，画面闪烁，运动方向错误，失控抖动，不符合物理规律的液体运动";

function IconButton({ children, label, onClick }: { children: React.ReactNode; label: string; onClick?: () => void }) {
  return <button className="icon-button" aria-label={label} title={label} onClick={onClick}>{children}</button>;
}

function Pill({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "good" | "warn" | "purple" }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

function Confidence({ value }: { value: number }) {
  return (
    <div className="confidence">
      <span>{value}%</span>
      <i><b style={{ width: `${value}%` }} /></i>
    </div>
  );
}

function FilmFrame({ shot = 3, wide = false }: { shot?: number; wide?: boolean }) {
  return (
    <div className={`film-frame frame-${shot} ${wide ? "wide" : ""}`}>
      <div className="frame-grid" />
      <div className="product-stage">
        <div className="product-shadow" />
        <div className="cup">
          <i className="cup-rim" />
          <i className="cup-handle" />
          <i className="cup-glow" />
        </div>
      </div>
      <div className="frame-light" />
      <div className="frame-meta">SHOT {String(shot).padStart(2, "0")} · 9:16</div>
    </div>
  );
}

function Waveform({ progress = 64 }: { progress?: number }) {
  const bars = [24, 42, 31, 66, 38, 76, 52, 88, 46, 70, 35, 62, 91, 55, 43, 78, 32, 58, 83, 49, 70, 40, 61, 34, 72, 45, 84, 51, 64, 38, 56, 29, 68, 44, 74, 36, 60, 48, 80, 41];
  return (
    <div className="waveform" aria-label="音频波形">
      {bars.map((h, i) => <i key={i} className={i / bars.length * 100 < progress ? "active" : ""} style={{ height: `${h}%` }} />)}
      <span className="playhead" style={{ left: `${progress}%` }} />
    </div>
  );
}

function ProjectHeader({ view, onHome }: { view: View; onHome: () => void }) {
  return (
    <header className="workspace-topbar">
      <div>
        <div className="breadcrumbs"><button onClick={onHome}>8秒陶瓷咖啡短片</button><span>/</span><span>{titleMap[view]}</span></div>
        <h1>{titleMap[view]}</h1>
      </div>
      <div className="top-actions">
        <Pill tone="good">● Demo 模式</Pill>
        <IconButton label="通知">⌁</IconButton>
        <button className="avatar" onClick={() => onHome()}>M</button>
      </div>
    </header>
  );
}

function Sidebar({ view, navigate, collapsed, setCollapsed }: { view: View; navigate: (v: View) => void; collapsed: boolean; setCollapsed: (v: boolean) => void }) {
  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="brand-row">
        <button className="brand" onClick={() => navigate("home")} aria-label="返回首页">
          <span className="brand-mark">M</span>
          {!collapsed && <span>Motion<span>DNA</span></span>}
        </button>
        <IconButton label={collapsed ? "展开导航" : "收起导航"} onClick={() => setCollapsed(!collapsed)}>‹</IconButton>
      </div>
      {!collapsed && <button className="new-project" onClick={() => navigate("new")}>＋ 新建重构项目</button>}
      <nav>
        {nav.map((item) => (
          <div key={item.id}>
            {item.section && !collapsed && <div className="nav-section">{item.section}</div>}
            <button className={view === item.id ? "active" : ""} onClick={() => navigate(item.id)} title={item.label}>
              <span>{item.icon}</span>{!collapsed && item.label}
              {!collapsed && item.id === "upload" && <em>100%</em>}
            </button>
          </div>
        ))}
      </nav>
      {!collapsed && (
        <div className="storage">
          <div><span>存储空间</span><b>2.4 / 20 GB</b></div>
          <i><b /></i>
          <small>原始视频将在 29 天后自动过期</small>
        </div>
      )}
    </aside>
  );
}

export function MotionDNAApp() {
  const [view, setView] = useState<View>("home");
  const [collapsed, setCollapsed] = useState(false);
  const [toast, setToast] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [projectName, setProjectName] = useState("8秒陶瓷咖啡短片");
  const [category, setCategory] = useState("产品广告");
  const [file, setFile] = useState<File | null>(null);
  const [localVideo, setLocalVideo] = useState<LocalVideoAnalysis | null>(null);
  const [videoReading, setVideoReading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [analysisProgress, setAnalysisProgress] = useState(100);
  const [analysisRunning, setAnalysisRunning] = useState(false);
  const [selectedShot, setSelectedShot] = useState(3);
  const [activeShots, setActiveShots] = useState(shots);
  const [newSubject, setNewSubject] = useState("一只无品牌手作陶瓷咖啡杯");
  const [newScene, setNewScene] = useState("深色石材吧台，晨间薄雾与暖光穿过百叶窗");
  const [difference, setDifference] = useState(82);
  const [cameraStrength, setCameraStrength] = useState(72);
  const [globalPrompt, setGlobalPrompt] = useState(globalPromptDefault);
  const [negativePrompt, setNegativePrompt] = useState(negativeDefault);
  const [promptVersion, setPromptVersion] = useState(3);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [resultReady, setResultReady] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoUrlRef = useRef("");

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => () => {
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
  }, []);

  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => {
      setGenerationProgress((p) => {
        const next = Math.min(100, p + (p < 70 ? 7 : 3));
        if (next === 100) {
          window.clearInterval(timer);
          setGenerating(false);
          setResultReady(true);
          setToast("生成完成：5 个镜头已拼接");
          window.setTimeout(() => setView("result"), 450);
        }
        return next;
      });
    }, 420);
    return () => window.clearInterval(timer);
  }, [generating]);

  const navigate = (next: View) => {
    setView(next);
    setMobileNav(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const notify = (message: string) => setToast(message);

  const selectVideo = async (selectedFile: File | null) => {
    if (!selectedFile) return;
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = "";
    }
    setFile(selectedFile);
    setLocalVideo(null);
    setVideoError("");
    setVideoReading(true);
    setAnalysisProgress(0);
    try {
      const result = await analyzeVideoLocally(selectedFile);
      videoUrlRef.current = result.url;
      setLocalVideo(result);
      setActiveShots(result.shots);
      setSelectedShot(1);
      notify(`已读取真实视频：${result.width}×${result.height}，识别 ${result.shots.length} 个片段`);
    } catch (error) {
      setVideoError(error instanceof Error ? error.message : "无法识别该视频");
      setFile(null);
    } finally {
      setVideoReading(false);
    }
  };

  const removeVideo = () => {
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    videoUrlRef.current = "";
    setFile(null);
    setLocalVideo(null);
    setVideoError("");
    setAnalysisProgress(0);
    setActiveShots(shots);
  };

  const startAnalysis = () => {
    if (!localVideo) {
      notify("请先等待视频读取完成");
      return;
    }
    setAnalysisProgress(4);
    setAnalysisRunning(true);
    notify("开始基于真实代表帧进行本地预分析");
    let p = 4;
    const timer = window.setInterval(() => {
      p += 8;
      setAnalysisProgress(Math.min(p, 100));
      if (p >= 100) {
        window.clearInterval(timer);
        setAnalysisRunning(false);
        notify(`分析完成：识别到 ${activeShots.length} 个镜头`);
      }
    }, 180);
  };

  const createProject = () => {
    notify(`项目“${projectName || "未命名项目"}”已创建`);
    navigate("upload");
  };

  const savePrompt = () => {
    setPromptVersion((v) => v + 1);
    notify(`提示词版本 v${promptVersion + 1} 已保存`);
  };

  const optimizePrompt = () => {
    setGlobalPrompt((p) => `${p}\n镜头连续性要求：保持主体材质、运动方向与主光方向跨镜头一致，转场节点严格对齐节拍。`);
    notify("已增强连续性与模型可执行性");
  };

  const copyText = async (text: string, message = "已复制到剪贴板") => {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      notify("复制受浏览器限制，请手动选择文本");
    }
  };

  const exportFile = (type: "json" | "md") => {
    const data = type === "json"
      ? JSON.stringify({ project: projectName, globalPrompt, shots: activeShots, negativePrompt, contentDifference: difference }, null, 2)
      : `# ${projectName}\n\n## 全局提示词\n\n${globalPrompt}\n\n## 负面提示词\n\n${negativePrompt}`;
    const blob = new Blob([data], { type: type === "json" ? "application/json" : "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `motiondna-${projectName}.${type}`;
    anchor.click();
    URL.revokeObjectURL(url);
    notify(`已导出 ${type.toUpperCase()} 文件`);
  };

  if (view === "home") return <Landing navigate={navigate} />;
  if (view === "login") return <Login navigate={navigate} notify={notify} />;

  return (
    <div className="app-shell">
      <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="打开项目导航">☰</button>
      <div className={mobileNav ? "mobile-sidebar open" : "mobile-sidebar"} onClick={() => setMobileNav(false)}>
        <div onClick={(e) => e.stopPropagation()}>
          <Sidebar view={view} navigate={navigate} collapsed={false} setCollapsed={() => setMobileNav(false)} />
        </div>
      </div>
      <Sidebar view={view} navigate={navigate} collapsed={collapsed} setCollapsed={setCollapsed} />
      <main className="workspace">
        <ProjectHeader view={view} onHome={() => navigate("projects")} />
        <div className="workspace-content">
          {view === "projects" && <Dashboard navigate={navigate} />}
          {view === "new" && <NewProject name={projectName} setName={setProjectName} category={category} setCategory={setCategory} onCreate={createProject} />}
          {view === "upload" && <Upload file={file} localVideo={localVideo} reading={videoReading} error={videoError} onSelectFile={selectVideo} onRemoveFile={removeVideo} fileRef={fileRef} progress={analysisProgress} running={analysisRunning} startAnalysis={startAnalysis} navigate={navigate} notify={notify} />}
          {view === "shots" && <Shots shots={activeShots} setShots={setActiveShots} selected={selectedShot} setSelected={setSelectedShot} notify={notify} />}
          {view === "dna" && <StyleDNA navigate={navigate} />}
          {view === "creative" && <Creative subject={newSubject} setSubject={setNewSubject} scene={newScene} setScene={setNewScene} difference={difference} setDifference={setDifference} camera={cameraStrength} setCamera={setCameraStrength} navigate={navigate} notify={notify} />}
          {view === "prompts" && <Prompts globalPrompt={globalPrompt} setGlobalPrompt={setGlobalPrompt} negative={negativePrompt} setNegative={setNegativePrompt} version={promptVersion} save={savePrompt} optimize={optimizePrompt} copy={copyText} exportFile={exportFile} navigate={navigate} notify={notify} />}
          {view === "generate" && <Generate progress={generationProgress} generating={generating} start={() => { setGenerationProgress(3); setGenerating(true); setResultReady(false); notify("已提交 Mock 生成任务"); }} navigate={navigate} />}
          {view === "result" && <Result ready={resultReady} navigate={navigate} notify={notify} exportFile={exportFile} />}
          {view === "history" && <History navigate={navigate} notify={notify} />}
          {view === "models" && <Models notify={notify} />}
          {view === "settings" && <Settings notify={notify} />}
          {view === "admin" && <Admin notify={notify} />}
        </div>
      </main>
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
    </div>
  );
}

function Landing({ navigate }: { navigate: (v: View) => void }) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <button className="brand" onClick={() => navigate("home")}><span className="brand-mark">M</span><span>Motion<span>DNA</span></span></button>
        <nav><a href="#workflow">工作流程</a><a href="#demo">能力演示</a><a href="#ethics">隐私与版权</a></nav>
        <div><button className="ghost-button" onClick={() => navigate("login")}>登录</button><button className="primary-button small" onClick={() => navigate("new")}>免费开始</button></div>
      </header>
      <main>
        <section className="hero">
          <div className="eyebrow"><span>●</span> AI VIDEO STYLE INTELLIGENCE</div>
          <h1>上传一段参考视频，提取它的镜头语言，<em>生成属于你的全新短片。</em></h1>
          <p>自动拆解运镜、景别、构图、光影、色彩、转场与节奏，将参考视频转化为可编辑的视频风格 DNA 和分镜提示词。</p>
          <div className="hero-actions"><button className="primary-button" onClick={() => navigate("new")}>上传视频开始解析 <span>↗</span></button><button className="ghost-button" onClick={() => navigate("projects")}>▶ 查看演示项目</button></div>
          <div className="trust-row"><span>✓ 不复制人物身份</span><span>✓ 不复刻品牌与字幕</span><span>✓ 不使用视频训练公共模型</span></div>
        </section>
        <section className="hero-product" id="demo">
          <div className="hero-video"><FilmFrame shot={3} wide /><div className="video-controls"><button>▶</button><Waveform progress={48} /><span>00:03.8 / 00:08.0</span></div></div>
          <div className="floating-card fc-left"><small>CAMERA MOTION</small><b>缓慢推镜 + 右向跟拍</b><div className="motion-line"><i /><span>→</span></div><footer><Pill tone="good">置信度 94%</Pill><span>速度曲线 Ease in-out</span></footer></div>
          <div className="floating-card fc-right"><small>STYLE DNA</small><div className="mini-radar"><span>电影感</span><b>87</b></div><ul><li><i />低调暖侧光</li><li><i />冷灰琥珀色系</li><li><i />紧凑渐进节奏</li></ul></div>
        </section>
        <section className="three-steps" id="workflow">
          <div className="section-heading"><span>简单三步</span><h2>从参考，到全新表达</h2><p>学习视听语言，不复制原始内容。</p></div>
          <div className="step-grid">
            {[
              ["01", "上传参考视频", "抽取关键帧、音频波形与时间轴，自动识别镜头边界。", "↥"],
              ["02", "提取风格 DNA", "拆解运镜、构图、光影、色彩、节奏与叙事结构。", "✦"],
              ["03", "生成全新视频", "换成你的主体和场景，获得可执行提示词与新短片。", "▶"],
            ].map((s) => <article key={s[0]}><span>{s[0]}</span><i>{s[3]}</i><h3>{s[1]}</h3><p>{s[2]}</p></article>)}
          </div>
        </section>
        <section className="feature-band">
          <div><Pill tone="purple">镜头级分析</Pill><h2>把“感觉”变成<br />可编辑的参数。</h2><p>系统优先使用程序计算运动、时长、节拍和镜头边界，再由多模态模型理解语义与审美。</p><button className="text-button" onClick={() => navigate("shots")}>探索镜头拆解 →</button></div>
          <div className="analysis-card"><div className="card-head"><span>SHOT 03 · 00:03.1—00:04.6</span><Confidence value={89} /></div><FilmFrame shot={3} /><div className="analysis-grid"><span><small>景别</small><b>微距特写</b></span><span><small>运镜</small><b>横移 + 拉焦</b></span><span><small>构图</small><b>对角线</b></span><span><small>光线</small><b>硬质轮廓光</b></span></div></div>
          <div className="prompt-snippet"><div><span>分镜提示词 · 英文专业版</span><Pill tone="good">可执行</Pill></div><p><b>SHOT 03 — 1.5s</b><br />Macro close-up of ceramic glaze. Camera trucks slowly right while focus shifts from the rim to the amber highlight...</p><footer><span>无品牌 · 无原人物 · 内容差异 82%</span><button onClick={() => navigate("prompts")}>⌘</button></footer></div>
        </section>
        <section className="ethics" id="ethics"><div><span className="shield">◇</span><div><h2>学习风格，不复制身份。</h2><p>人物、品牌、字幕、对白、音乐、故事与受保护角色必须重构。平台不提供逐帧克隆、去水印或真人身份冒用功能。</p></div><button className="ghost-button" onClick={() => navigate("settings")}>查看隐私设置</button></div></section>
      </main>
      <footer className="landing-footer"><div className="brand"><span className="brand-mark">M</span><span>Motion<span>DNA</span></span></div><p>视频风格解析与创作工作站 · Demo 模式可完整体验</p><span>© 2026 MotionDNA</span></footer>
    </div>
  );
}

function Login({ navigate, notify }: { navigate: (v: View) => void; notify: (s: string) => void }) {
  return (
    <div className="auth-page">
      <button className="brand auth-brand" onClick={() => navigate("home")}><span className="brand-mark">M</span><span>Motion<span>DNA</span></span></button>
      <div className="auth-art"><div className="auth-orbit"><span /><i /><b /></div><h2>把参考视频的视听语言<br />变成你的创作能力。</h2><p>安全抽象风格，重构全部具体内容。</p></div>
      <form className="auth-card" onSubmit={(e) => { e.preventDefault(); notify("欢迎回来，已进入演示工作区"); navigate("projects"); }}>
        <Pill tone="purple">WORKSPACE ACCESS</Pill><h1>登录 MotionDNA</h1><p>继续你的风格解析与生成项目</p>
        <label>工作邮箱<input type="email" placeholder="name@studio.com" required /></label>
        <label>密码<input type="password" placeholder="至少 8 位" minLength={8} required /></label>
        <div className="form-row"><label className="check"><input type="checkbox" defaultChecked /> 保持登录</label><button type="button" className="link-button" onClick={() => notify("重置链接已进入演示发送队列")}>忘记密码？</button></div>
        <button className="primary-button full" type="submit">登录工作区 →</button>
        <div className="or"><span />或<span /></div>
        <button className="ghost-button full" type="button" onClick={() => { notify("演示账户已创建"); navigate("projects"); }}>创建免费账户</button>
        <small>继续即表示同意《服务条款》与《隐私政策》</small>
      </form>
    </div>
  );
}

function Dashboard({ navigate }: { navigate: (v: View) => void }) {
  return (
    <div className="dashboard">
      <section className="welcome-strip"><div><Pill tone="purple">MOTIONDNA WORKSPACE</Pill><h2>早上好，Mia。<br />继续把灵感变成新镜头。</h2><p>你有 1 个已分析项目和 2 个待处理生成任务。</p><button className="primary-button" onClick={() => navigate("new")}>＋ 新建重构项目</button></div><div className="welcome-visual"><FilmFrame shot={4} wide /><span className="score-ring">87<small>风格得分</small></span></div></section>
      <div className="stats-row"><article><span>进行中项目</span><b>03</b><small>本周 +2</small></article><article><span>已解析视频</span><b>12</b><small>总时长 04:38</small></article><article><span>生成短片</span><b>28</b><small>成功率 94.6%</small></article><article><span>剩余额度</span><b>742</b><small>约 31 次生成</small></article></div>
      <div className="section-title"><div><h2>最近项目</h2><p>从上次停下的地方继续</p></div><button className="text-button" onClick={() => navigate("history")}>查看全部 →</button></div>
      <div className="project-grid">
        <button className="project-card featured" onClick={() => navigate("shots")}><FilmFrame shot={3} /><div><Pill tone="good">分析完成</Pill><h3>8秒陶瓷咖啡短片</h3><p>产品广告 · 5 个镜头 · Kling 2.1</p><footer><span>今天 09:42</span><b>打开项目 →</b></footer></div></button>
        <button className="project-card" onClick={() => navigate("generate")}><div className="abstract-cover travel"><span>64%</span></div><div><Pill tone="warn">生成中</Pill><h3>海岸旅行宣传片</h3><p>旅行宣传 · 8 个镜头 · Veo</p><footer><span>昨天 18:20</span><b>查看进度 →</b></footer></div></button>
        <button className="project-card" onClick={() => navigate("creative")}><div className="abstract-cover car"><span>✦</span></div><div><Pill>草稿</Pill><h3>电动概念车发布</h3><p>汽车短片 · 创作简报待完善</p><footer><span>7月 28日</span><b>继续编辑 →</b></footer></div></button>
      </div>
    </div>
  );
}

function NewProject({ name, setName, category, setCategory, onCreate }: { name: string; setName: (v: string) => void; category: string; setCategory: (v: string) => void; onCreate: () => void }) {
  const categories = ["产品广告", "人物短片", "旅行宣传", "美食视频", "电商展示", "汽车短片", "建筑空间", "剧情片段", "社交媒体", "自定义"];
  return (
    <div className="form-page">
      <div className="page-intro"><Pill tone="purple">STEP 01 / 08</Pill><h2>先定义这次创作</h2><p>项目类型会帮助系统选择更合适的分析维度和提示词模板。</p></div>
      <div className="form-card">
        <label className="large-label">项目名称<input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：夏季新品 15 秒广告" /></label>
        <fieldset><legend>使用场景</legend><div className="category-grid">{categories.map((item) => <button key={item} className={category === item ? "selected" : ""} onClick={() => setCategory(item)}><span>{["◇","◉","△","◌","▣","⬡","▦","◐","⌁","＋"][categories.indexOf(item)]}</span>{item}<i>{category === item ? "✓" : ""}</i></button>)}</div></fieldset>
        <div className="privacy-confirm"><span>◇</span><label><b>合规分析确认</b><p>我确认拥有该视频的使用权，或仅将其用于合法的风格分析和学习。平台不会默认复制原视频人物身份、品牌、字幕、音乐、受保护角色和具体情节。</p><input type="checkbox" defaultChecked /> 我已阅读并确认</label></div>
        <div className="form-actions"><button className="ghost-button" onClick={() => history.back()}>取消</button><button className="primary-button" onClick={onCreate} disabled={!name.trim()}>创建并上传视频 →</button></div>
      </div>
    </div>
  );
}

function Upload({ file, localVideo, reading, error, onSelectFile, onRemoveFile, fileRef, progress, running, startAnalysis, navigate, notify }: {
  file: File | null;
  localVideo: LocalVideoAnalysis | null;
  reading: boolean;
  error: string;
  onSelectFile: (file: File | null) => void;
  onRemoveFile: () => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  progress: number;
  running: boolean;
  startAnalysis: () => void;
  navigate: (v: View) => void;
  notify: (s: string) => void;
}) {
  const stages = ["文件上传", "读取视频信息", "抽取关键帧", "识别镜头边界", "分析摄像机运动", "分析主体动作", "分析光影和色彩", "分析音频节奏", "生成风格DNA", "生成分镜提示词", "分析完成"];
  const current = Math.min(stages.length - 1, Math.floor(progress / (100 / stages.length)));
  return (
    <div className="upload-page">
      <section className="upload-main">
        <div className="step-line"><Pill tone="purple">STEP 02 / 08</Pill><span>参考视频仅用于抽象风格分析</span></div>
        {!file ? (
          <button className="dropzone" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onSelectFile(e.dataTransfer.files[0] || null); }}>
            <input ref={fileRef} type="file" accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => { onSelectFile(e.target.files?.[0] || null); e.target.value = ""; }} />
            <span className="upload-icon">↥</span><h2>拖拽参考视频到这里</h2><p>或点击选择 MP4、MOV、WEBM 文件</p><small>单文件最大 2 GB · 建议时长 3 秒—5 分钟</small>
          </button>
        ) : reading ? (
          <div className="video-reading">
            <span className="spinner" />
            <h2>正在读取真实视频</h2>
            <p>本地解析时长、分辨率、音轨，并抽取代表帧；视频不会离开你的设备。</p>
            <small>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</small>
          </div>
        ) : (
          <div className="uploaded-file">
            {localVideo ? <video className="local-video-preview" src={localVideo.url} controls playsInline preload="metadata" /> : <FilmFrame shot={2} wide />}
            {localVideo?.frames.length ? <div className="representative-frames">{localVideo.frames.map((frame, index) => <img key={frame.slice(-24)} src={frame} alt={`代表帧 ${index + 1}`} />)}</div> : null}
            <div className="file-info">
              <div>
                <Pill tone="good">✓ 本地识别成功</Pill>
                <h2>{file.name}</h2>
                {localVideo ? (
                  <p>{(file.size / 1024 / 1024).toFixed(1)} MB · {localVideo.width} × {localVideo.height} · {formatTimestamp(localVideo.duration)} · {localVideo.aspectRatio} · {localVideo.hasAudio ? "检测到音轨" : "未检测到音轨"} · {localVideo.colorLabel}</p>
                ) : <p>等待读取视频信息</p>}
              </div>
              <button className="ghost-button" onClick={onRemoveFile}>更换视频</button>
            </div>
          </div>
        )}
        {error && <div className="video-error"><span>!</span><div><b>无法识别视频</b><p>{error}。请确认文件可在系统播放器中正常播放，或重新导出为 H.264 MP4。</p></div><button onClick={() => fileRef.current?.click()}>重新选择</button></div>}
        <div className="analysis-options"><h3>分析范围</h3><div className="radio-grid">{["完整深度分析", "自动选取代表性片段", "仅分析运镜", "仅分析色彩和光影", "仅分析剪辑节奏", "指定时间段"].map((x, i) => <label key={x}><input type="radio" name="range" defaultChecked={i === 0} /><span><b>{x}</b><small>{i === 0 ? "全部 11 项分析，约 2—4 分钟" : "更快完成专项分析"}</small></span></label>)}</div></div>
      </section>
      <aside className="progress-panel">
        <div className="progress-head"><div><small>LOCAL ANALYSIS PIPELINE</small><h3>{reading ? "读取真实视频" : progress === 100 ? "分析已完成" : running ? stages[current] : localVideo ? "视频已就绪" : "等待上传"}</h3></div><span className="progress-orb">{reading ? "…" : progress}<small>{reading ? "" : "%"}</small></span></div>
        <div className="big-progress"><i style={{ width: `${progress}%` }} /></div>
        <div className="stage-list">{stages.map((s, i) => <div key={s} className={i < current || progress === 100 ? "done" : i === current && running ? "current" : ""}><span>{i < current || progress === 100 ? "✓" : String(i + 1).padStart(2, "0")}</span><b>{s}</b>{i === current && running && <em>进行中</em>}</div>)}</div>
        <div className="progress-actions">{progress < 100 ? <button className="primary-button full" onClick={startAnalysis} disabled={running || reading || !localVideo}>{running ? "正在分析…" : "开始本地分析"}</button> : <button className="primary-button full" onClick={() => navigate("shots")}>查看 {localVideo?.shots.length || 5} 个分镜 →</button>}<button className="link-button" onClick={() => notify("离线版不会上传或保留原始视频")}>隐私说明</button></div>
      </aside>
    </div>
  );
}

function Shots({ shots, setShots, selected, setSelected, notify }: { shots: Shot[]; setShots: (s: Shot[]) => void; selected: number; setSelected: (n: number) => void; notify: (s: string) => void }) {
  const shot = shots.find((s) => s.id === selected) || shots[0];
  const updateShot = (patch: Partial<Shot>) => setShots(shots.map((s) => s.id === shot.id ? { ...s, ...patch } : s));
  return (
    <div className="editor-layout">
      <section className="video-column">
        <div className="viewer-toolbar"><div><button className="active">参考视频</button><button onClick={() => notify("低帧率分析视图已切换")}>分析视图</button></div><span>1080 × 1920 · 30 FPS · 00:08.0</span><div><IconButton label="适应画布">⌗</IconButton><IconButton label="全屏">⛶</IconButton></div></div>
        <div className="main-viewer"><FilmFrame shot={shot.id} wide /><button className="viewer-play">▶</button><span className="motion-overlay">CAMERA {shot.move.toUpperCase()} →</span></div>
        <div className="transport"><button>◀</button><button>▶</button><span>{shot.start}</span><Waveform progress={(shot.id - .5) * 20} /><span>00:08.0</span><button>♩</button></div>
        <div className="timeline-head"><div><b>镜头时间轴</b><span>{shots.length} SHOTS</span></div><div><button onClick={() => notify("时间轴已放大")}>＋</button><button onClick={() => notify("时间轴已缩小")}>－</button><button onClick={() => notify("时间轴已适应窗口")}>适应</button></div></div>
        <div className="shot-timeline">{shots.map((s) => <button key={s.id} className={selected === s.id ? "selected" : ""} style={{ flex: parseFloat(s.duration) }} onClick={() => setSelected(s.id)}><FilmFrame shot={s.id} /><span>0{s.id}</span><small>{s.duration}</small>{s.locked && <i>⌾</i>}</button>)}</div>
        <div className="timeline-actions"><button onClick={() => { const copy = { ...shot, id: Math.max(...shots.map(s => s.id)) + 1, locked: false }; setShots([...shots, copy]); notify(`镜头 ${shot.id} 已拆分为两个片段`); }}>⌁ 拆分镜头</button><button onClick={() => notify("请选择两个相邻镜头后合并")}>⊕ 合并镜头</button><button onClick={() => { updateShot({ locked: !shot.locked }); notify(shot.locked ? "镜头已解锁" : "镜头已锁定"); }}>{shot.locked ? "◉ 解锁" : "◎ 锁定"}</button><button className="danger" onClick={() => { if (shots.length > 1) { setShots(shots.filter(s => s.id !== shot.id)); setSelected(shots.find(s => s.id !== shot.id)?.id || 1); notify("无关镜头已移除"); } }}>⌫ 删除</button></div>
      </section>
      <aside className="inspector">
        <div className="inspector-head"><div><Pill tone="purple">SHOT {String(shot.id).padStart(2, "0")}</Pill><h3>{shot.title}</h3><span>{shot.start} — {shot.end} · {shot.duration}</span></div><Confidence value={shot.confidence} /></div>
        <div className="tab-row"><button className="active">镜头分析</button><button onClick={() => notify("运动曲线视图已加载")}>运动曲线</button><button onClick={() => notify("原始数据 JSON 已准备")}>原始数据</button></div>
        <div className="inspector-scroll">
          <AnalysisSection title="画面与景别" icon="▣"><p>{shot.title}，主体身份与品牌信息已抽象化。</p><div className="tag-row"><Pill tone="purple">{shot.size}</Pill><Pill>低机位</Pill><Pill>约等效中长焦感</Pill></div></AnalysisSection>
          <AnalysisSection title="摄像机运动" icon="→"><div className="motion-diagram"><span>START</span><i /><b>→</b><span>END</span></div><dl><div><dt>运动类型</dt><dd>{shot.move}</dd></div><div><dt>速度变化</dt><dd>缓入 → 匀速 → 缓出</dd></div><div><dt>平滑程度</dt><dd>高 · 稳定器感</dd></div><div><dt>与主体同步</dt><dd>动作峰值前 0.2s 到位</dd></div></dl></AnalysisSection>
          <AnalysisSection title="主体动作" icon="◉"><dl><div><dt>位移</dt><dd>左下 → 画面中央</dd></div><div><dt>动作峰值</dt><dd>00:03.9</dd></div><div><dt>结束状态</dt><dd>主体稳定、视线向右</dd></div></dl></AnalysisSection>
          <AnalysisSection title="构图与光学" icon="⌗"><div className="tag-row"><Pill>{shot.composition}</Pill><Pill>浅景深</Pill><Pill>前景遮挡</Pill></div><p>主体占画面 38%，焦点从前景边缘转移到釉面高光。</p></AnalysisSection>
          <AnalysisSection title="光线与色彩" icon="☼"><div className="swatches"><i className="sw1" /><i className="sw2" /><i className="sw3" /><span>#1D242B · #99643E · #E2B47B</span></div><dl><div><dt>主光</dt><dd>{shot.light}</dd></div><div><dt>色彩</dt><dd>{shot.color}</dd></div><div><dt>光比</dt><dd>约 1:5 · 低调</dd></div></dl></AnalysisSection>
          <button className="ghost-button full" onClick={() => { updateShot({ confidence: Math.min(99, shot.confidence + 2) }); notify(`镜头 ${shot.id} 已重新分析`); }}>↻ 重新分析此镜头</button>
        </div>
      </aside>
    </div>
  );
}

function AnalysisSection({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return <section className="analysis-section"><button onClick={() => setOpen(!open)}><span>{icon}</span><b>{title}</b><i>{open ? "−" : "+"}</i></button>{open && <div>{children}</div>}</section>;
}

function StyleDNA({ navigate }: { navigate: (v: View) => void }) {
  const radar = [87, 92, 76, 84, 89, 73];
  return (
    <div className="dna-page">
      <section className="dna-hero"><div><Pill tone="good">分析可信度 92%</Pill><h2>克制、精密、渐进的<br />商业电影感。</h2><p>以微距材质细节建立质感，通过缓入缓出的稳定运镜逐步打开空间，在暖色高光峰值完成情绪收束。</p><div className="tag-row"><Pill tone="purple">低调暖侧光</Pill><Pill>微距质感</Pill><Pill>渐进节奏</Pill><Pill>冷灰琥珀</Pill></div></div><div className="dna-score"><span>STYLE DNA</span><b>87</b><small>/ 100</small><i>复现难度：中等</i></div></section>
      <div className="dna-grid">
        <article className="radar-card"><div className="card-head"><h3>风格维度</h3><span>全片级</span></div><div className="radar-visual">{radar.map((v, i) => <i key={i} style={{ transform: `rotate(${i * 60}deg)`, height: `${v * .9}px` }} />)}<span>87</span></div><div className="radar-labels">{["电影感 87", "运镜 92", "构图 76", "光影 84", "色彩 89", "节奏 73"].map(x => <span key={x}>{x}</span>)}</div></article>
        <article className="pattern-card"><div className="card-head"><h3>镜头语言规律</h3><Pill tone="purple">5 SHOTS</Pill></div><div className="rule-list"><div><span>01</span><p><b>由细节到空间</b>特写开场，以全景建立完整环境。</p></div><div><span>02</span><p><b>动作前置 0.2s</b>摄像机先于主体动作启动，形成引导感。</p></div><div><span>03</span><p><b>缓入缓出</b>全部主运镜使用平滑 S 曲线，无突兀加速。</p></div><div><span>04</span><p><b>方向连续</b>视觉动势统一向右，环绕镜头完成空间扩展。</p></div></div></article>
        <article className="color-card"><div className="card-head"><h3>色彩与光影</h3><span>3 主色</span></div><div className="color-spectrum"><i /><i /><i /></div><dl><div><dt>色温</dt><dd>环境 4400K 感 / 高光 3200K 感</dd></div><div><dt>对比</dt><dd>中高对比 · 黑位轻微抬升</dd></div><div><dt>主光</dt><dd>画面右后方侧逆光</dd></div><div><dt>质感</dt><dd>细腻颗粒 · 高光柔和滚降</dd></div></dl></article>
        <article className="structure-card"><div className="card-head"><h3>叙事与节奏结构</h3><span>118 BPM</span></div><div className="storyline"><span className="active"><i>0.0</i><b>揭示</b></span><span className="active"><i>1.4</i><b>动作</b></span><span className="peak"><i>3.1</i><b>细节峰值</b></span><span className="active"><i>4.6</i><b>空间打开</b></span><span><i>6.4</i><b>收束</b></span></div><Waveform progress={100} /><p>剪辑点与强拍平均偏差 0.08s，主体动作峰值在第 3、7 拍形成呼应。</p></article>
        <article className="boundary-card"><div className="card-head"><h3>重构边界</h3><Pill tone="good">已净化</Pill></div><div className="boundary-columns"><div><b>✓ 可复用</b><span>镜头数量与时长比例</span><span>运镜方向与速度曲线</span><span>色彩、光比与景深规律</span><span>节奏与转场结构</span></div><div><b>× 必须替换</b><span>人物身份与面部</span><span>商品、品牌与商标</span><span>字幕、对白与原音乐</span><span>具体故事与受保护角色</span></div></div></article>
      </div>
      <div className="sticky-action"><div><span>下一步</span><b>用这套风格 DNA 创作全新内容</b></div><button className="primary-button" onClick={() => navigate("creative")}>填写新内容简报 →</button></div>
    </div>
  );
}

function SliderRow({ label, value, setValue, min = 0, hint }: { label: string; value: number; setValue: (v: number) => void; min?: number; hint?: string }) {
  return <label className="slider-row"><div><span>{label}</span><b>{value}%</b></div><input type="range" min={min} max="100" value={value} onChange={(e) => setValue(Number(e.target.value))} style={{ "--value": `${value}%` } as React.CSSProperties} />{hint && <small>{hint}</small>}</label>;
}

function Creative({ subject, setSubject, scene, setScene, difference, setDifference, camera, setCamera, navigate, notify }: { subject: string; setSubject: (v: string) => void; scene: string; setScene: (v: string) => void; difference: number; setDifference: (v: number) => void; camera: number; setCamera: (v: number) => void; navigate: (v: View) => void; notify: (s: string) => void }) {
  const [mood, setMood] = useState("温暖、克制、精致");
  const [lighting, setLighting] = useState(78);
  const [color, setColor] = useState(84);
  const [rhythm, setRhythm] = useState(68);
  return (
    <div className="creative-layout">
      <section className="brief-form">
        <div className="page-intro compact"><Pill tone="purple">STEP 05 / 08</Pill><h2>替换内容，保留语言</h2><p>具体人物、商品、品牌与情节将全部重构。</p></div>
        <div className="form-card">
          <div className="two-cols"><label>新视频主题<input defaultValue="晨间手作咖啡的仪式感" /></label><label>视频用途<select defaultValue="产品广告"><option>产品广告</option><option>社交媒体</option><option>品牌短片</option></select></label></div>
          <label>新主体<textarea value={subject} onChange={(e) => setSubject(e.target.value)} rows={2} /></label>
          <label>主体动作<textarea defaultValue="咖啡缓慢注入杯中，蒸汽升起；杯身被轻轻转动，釉面高光掠过。" rows={3} /></label>
          <label>新场景<textarea value={scene} onChange={(e) => setScene(e.target.value)} rows={2} /></label>
          <div className="three-cols"><label>时间<select defaultValue="清晨"><option>清晨</option><option>午后</option><option>夜晚</option></select></label><label>天气<select defaultValue="薄雾"><option>薄雾</option><option>晴朗</option><option>雨天</option></select></label><label>情绪<input value={mood} onChange={(e) => setMood(e.target.value)} /></label></div>
          <div className="three-cols"><label>目标平台<select defaultValue="抖音 / Reels"><option>抖音 / Reels</option><option>小红书</option><option>YouTube</option></select></label><label>时长<select defaultValue="8 秒"><option>8 秒</option><option>10 秒</option><option>15 秒</option></select></label><label>画幅<select defaultValue="9:16"><option>9:16</option><option>16:9</option><option>1:1</option></select></label></div>
          <div className="two-cols"><label>必须出现的元素<input defaultValue="陶瓷纹理、咖啡蒸汽、晨光" /></label><label>必须避免的元素<input defaultValue="人物面部、文字、商标、塑料材质" /></label></div>
          <div className="toggle-row"><label><input type="checkbox" defaultChecked /><span>需要环境音</span></label><label><input type="checkbox" /><span>需要对白</span></label><label><input type="checkbox" /><span>需要字幕</span></label><label><input type="checkbox" defaultChecked /><span>锁定主体一致性</span></label></div>
        </div>
      </section>
      <aside className="style-controls">
        <div className="control-head"><div><small>STYLE TRANSFER</small><h3>风格保留参数</h3></div><button className="link-button" onClick={() => notify("参数已恢复安全默认值")}>恢复默认</button></div>
        <div className="difference-score"><div><span>新内容差异度</span><b>{difference}%</b></div><p>{difference >= 70 ? "安全范围：主体、场景与情节已充分重构。" : "需至少 70%，以避免与参考内容过于接近。"}</p></div>
        <SliderRow label="新内容差异度" value={difference} setValue={(v) => setDifference(Math.max(70, v))} min={70} hint="安全下限 70%" />
        <div className="divider" />
        <SliderRow label="运镜保留强度" value={camera} setValue={setCamera} />
        <SliderRow label="色彩风格保留" value={color} setValue={setColor} />
        <SliderRow label="光影风格保留" value={lighting} setValue={setLighting} />
        <SliderRow label="节奏结构保留" value={rhythm} setValue={setRhythm} />
        <SliderRow label="构图保留强度" value={74} setValue={() => notify("构图保留已调整")} />
        <div className="divider" />
        <SliderRow label="创意变化幅度" value={61} setValue={() => notify("创意变化已调整")} />
        <SliderRow label="主体运动强度" value={54} setValue={() => notify("主体运动已调整")} />
        <SliderRow label="画面稳定程度" value={88} setValue={() => notify("稳定程度已调整")} />
        <div className="style-preview"><small>预估输出</small><div><Pill tone="good">内容差异 {difference}%</Pill><Pill tone="purple">风格继承 79%</Pill></div><p>预计风格相似度高，内容安全差异充分，适合进入提示词生成。</p></div>
        <button className="primary-button full" onClick={() => navigate("prompts")}>生成分镜提示词 →</button>
      </aside>
    </div>
  );
}

function Prompts({ globalPrompt, setGlobalPrompt, negative, setNegative, version, save, optimize, copy, exportFile, navigate, notify }: { globalPrompt: string; setGlobalPrompt: (v: string) => void; negative: string; setNegative: (v: string) => void; version: number; save: () => void; optimize: () => void; copy: (s: string, m?: string) => void; exportFile: (t: "json" | "md") => void; navigate: (v: View) => void; notify: (s: string) => void }) {
  const [tab, setTab] = useState<"global" | "shots" | "negative" | "json" | "english">("global");
  const [selected, setSelected] = useState(1);
  const shotPrompt = `镜头 ${selected} · ${shots[selected - 1]?.duration || "1.5s"}\n${shots[selected - 1]?.title}。${shots[selected - 1]?.size}，低机位，${shots[selected - 1]?.move}；${shots[selected - 1]?.composition}，主体位于画面中央偏右。${shots[selected - 1]?.light}，${shots[selected - 1]?.color}，浅景深，细腻高光滚降。镜头末尾保持主体朝右的运动趋势，与下一镜头进行动作匹配硬切。`;
  const promptBody = useMemo(() => {
    if (tab === "global") return globalPrompt;
    if (tab === "shots") return shotPrompt;
    if (tab === "negative") return negative;
    if (tab === "english") return "An 8-second vertical premium product film featuring an unbranded handcrafted ceramic coffee cup in a dark stone interior. Begin with a low-angle macro reveal, then use a smooth rightward tracking move and a restrained 20-degree orbit. Low-key warm side lighting, cool gray ambience, amber highlights, shallow depth of field, fine film grain, consistent subject material and physically plausible steam.";
    return JSON.stringify({ global: globalPrompt, shots: shots.map(s => ({ duration: s.duration, camera: s.move, composition: s.composition, light: s.light })), negative, safety: { contentDifference: 82, preserveIdentity: false, preserveBrand: false } }, null, 2);
  }, [tab, globalPrompt, shotPrompt, negative]);
  return (
    <div className="prompt-workbench">
      <div className="prompt-toolbar"><div className="tab-row">{[["global","全局提示词"],["shots","分镜提示词"],["negative","负面提示词"],["json","结构化 JSON"],["english","英文专业版"]].map(([id, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id as typeof tab)}>{label}</button>)}</div><div><Pill tone="good">v{version} 已保存</Pill><button className="ghost-button small" onClick={save}>保存版本</button></div></div>
      <div className="prompt-layout">
        {tab === "shots" && <aside className="shot-list-panel"><div><span>分镜提示词</span><b>5 SHOTS</b></div>{shots.map(s => <button key={s.id} className={selected === s.id ? "active" : ""} onClick={() => setSelected(s.id)}><FilmFrame shot={s.id} /><span><b>SHOT {String(s.id).padStart(2, "0")}</b><small>{s.duration} · {s.move}</small></span><i>›</i></button>)}</aside>}
        <section className="prompt-editor">
          <header><div><small>{tab.toUpperCase()} PROMPT</small><h3>{tab === "shots" ? `镜头 ${String(selected).padStart(2, "0")} · 模型可执行描述` : "全片统一风格与内容描述"}</h3></div><div><IconButton label="撤销">↶</IconButton><IconButton label="重做">↷</IconButton><IconButton label="复制" onClick={() => copy(promptBody)}>⧉</IconButton></div></header>
          <textarea className={tab === "json" ? "code-editor" : ""} value={promptBody} onChange={(e) => { if (tab === "global") setGlobalPrompt(e.target.value); if (tab === "negative") setNegative(e.target.value); }} readOnly={!["global","negative"].includes(tab)} spellCheck={false} />
          <footer><span>{promptBody.length} 字符 · 约 {Math.ceil(promptBody.length / 2.2)} tokens</span><span><i className="safe-dot" /> 未检测到原始身份、品牌或复制指令</span></footer>
        </section>
        <aside className="prompt-actions">
          <h3>智能优化</h3><button onClick={optimize}><span>✦</span><b>一键优化</b><small>增强清晰度与连续性</small></button><button onClick={() => { setGlobalPrompt(globalPrompt.slice(0, Math.floor(globalPrompt.length * .72))); notify("提示词已缩短 28%"); }}><span>↙</span><b>一键缩短</b><small>保留核心约束</small></button><button onClick={() => { setGlobalPrompt(`${globalPrompt}\n运镜强化：增加可控的推镜加速度与空间视差，但保持画面稳定。`); notify("已增强运镜描述"); }}><span>→</span><b>增强运镜</b><small>强化方向与速度曲线</small></button><button onClick={() => { setGlobalPrompt(`${globalPrompt}\n电影质感：柔和高光滚降、克制颗粒与低调光比。`); notify("已增强电影感"); }}><span>◐</span><b>增强电影感</b><small>优化光影与材质</small></button><button onClick={() => notify("已扫描并修复 1 处镜头方向冲突")}><span>⌁</span><b>修复镜头冲突</b><small>连续性与运动方向</small></button>
          <div className="export-box"><h4>导出与适配</h4><button onClick={() => exportFile("md")}>↓ 导出 Markdown</button><button onClick={() => exportFile("json")}>↓ 导出 JSON</button><button onClick={() => copy(promptBody, "已复制模型适配版提示词")}>⧉ 复制纯文本</button></div>
          <button className="primary-button full" onClick={() => navigate("generate")}>进入视频生成 →</button>
        </aside>
      </div>
    </div>
  );
}

function Generate({ progress, generating, start, navigate }: { progress: number; generating: boolean; start: () => void; navigate: (v: View) => void }) {
  const stages = [["01","创建生成任务"],["02","生成镜头 1—2"],["03","生成镜头 3—5"],["04","检查首尾帧连续性"],["05","拼接与转场"],["06","节拍重新匹配"],["07","最终编码"]];
  return (
    <div className="generation-page">
      <section className="generation-preview"><div className="viewer-toolbar"><Pill tone="purple">OUTPUT PREVIEW</Pill><span>8 秒 · 9:16 · 1080p · 30 FPS</span></div><div className="generate-canvas"><FilmFrame shot={4} wide />{generating && <div className="generating-overlay"><span className="spinner" /><b>{progress}%</b><p>{progress < 30 ? "正在生成前两个镜头" : progress < 70 ? "正在渲染材质与光影" : "正在检查连续性并拼接"}</p></div>}</div><div className="generate-storyboard">{shots.map(s => <div key={s.id}><FilmFrame shot={s.id} /><span>SHOT 0{s.id}</span><i className={progress >= s.id * 15 ? "done" : ""}>{progress >= s.id * 15 ? "✓" : "…"}</i></div>)}</div></section>
      <aside className="generation-settings">
        <div className="control-head"><div><small>UNIFIED MODEL ADAPTER</small><h3>生成设置</h3></div><Pill tone="good">Demo</Pill></div>
        <label>视频模型<select defaultValue="MotionDNA Mock Adapter"><option>MotionDNA Mock Adapter</option><option>Kling 2.1（未配置）</option><option>Veo（未配置）</option><option>Runway（未配置）</option></select></label>
        <div className="model-capabilities"><span>✓ 负面提示词</span><span>✓ 首尾帧</span><span>✓ 固定种子</span><span>○ 原生音频</span></div>
        <div className="three-cols"><label>时长<select defaultValue="8 秒"><option>8 秒</option></select></label><label>画幅<select defaultValue="9:16"><option>9:16</option></select></label><label>分辨率<select defaultValue="1080p"><option>1080p</option><option>720p</option></select></label></div>
        <SliderRow label="提示词遵循度" value={86} setValue={() => {}} />
        <SliderRow label="创意度" value={42} setValue={() => {}} />
        <label>种子<input defaultValue="427019" /></label>
        <div className="toggle-list"><label><input type="checkbox" defaultChecked /><span><b>锁定主体</b><small>跨镜头保持材质与形态</small></span></label><label><input type="checkbox" defaultChecked /><span><b>锁定场景</b><small>保持光源和空间连续</small></span></label><label><input type="checkbox" defaultChecked /><span><b>分镜生成后拼接</b><small>适用于 8 秒以上视频</small></span></label></div>
        {(generating || progress > 0) && <div className="task-progress"><header><span>GEN #MD-240730</span><b>{progress}%</b></header><i><b style={{ width: `${progress}%` }} /></i><div>{stages.map((s, i) => <span key={s[0]} className={progress > (i + 1) * 13 ? "done" : progress > i * 13 ? "current" : ""}><i>{progress > (i + 1) * 13 ? "✓" : s[0]}</i>{s[1]}</span>)}</div></div>}
        {!generating && progress < 100 && <button className="primary-button full generate-button" onClick={start}>▶ 生成 1 个视频 <small>预计 45 秒 · Mock</small></button>}
        {progress === 100 && <button className="primary-button full" onClick={() => navigate("result")}>查看生成结果 →</button>}
      </aside>
    </div>
  );
}

function Result({ ready, navigate, notify, exportFile }: { ready: boolean; navigate: (v: View) => void; notify: (s: string) => void; exportFile: (t: "json" | "md") => void }) {
  const metrics = [["运镜",91],["节奏",86],["构图",78],["色彩",89],["光影",84],["镜头结构",94],["内容差异",82]];
  return (
    <div className="result-page">
      <div className="result-summary"><div><Pill tone="good">✓ 生成成功</Pill><h2>全新内容，熟悉的镜头语言。</h2><p>5 个镜头已通过连续性检查并完成拼接。</p></div><div><button className="ghost-button" onClick={() => exportFile("json")}>↓ 导出提示词</button><button className="primary-button" onClick={() => notify("演示视频下载任务已准备")}>↓ 下载视频</button></div></div>
      <div className="compare-grid">
        <article><header><span>参考视频</span><Pill>仅风格分析</Pill></header><div className="compare-video reference"><FilmFrame shot={2} wide /><button>▶</button></div><footer>00:08.0 · 1080 × 1920</footer></article>
        <article><header><span>新生成视频</span><Pill tone="good">RESULT v2</Pill></header><div className="compare-video output"><FilmFrame shot={4} wide /><button>▶</button></div><footer><span>00:08.0 · 1080 × 1920</span><span>Mock Adapter</span></footer></article>
      </div>
      <section className="similarity-card"><div><small>ABSTRACT STYLE SIMILARITY</small><b>86</b><span>/ 100</span><p>仅衡量运镜、节奏、构图、色彩、光影和镜头结构，不比较人物面部或具体物体。</p></div><div className="metric-bars">{metrics.map(([name, value]) => <div key={name as string}><span>{name}</span><i><b style={{ width: `${value}%` }} /></i><strong>{value}%</strong></div>)}</div></section>
      <section className="result-timeline"><div className="section-title"><div><h2>分镜结果</h2><p>可单独重做或替换任一镜头</p></div></div><div>{shots.map(s => <article key={s.id}><FilmFrame shot={s.id} /><div><Pill tone="good">✓ 完成</Pill><b>SHOT 0{s.id}</b><small>{s.duration} · {s.move}</small></div><button onClick={() => notify(`镜头 ${s.id} 已提交单独重做`)}>↻ 重做</button><button onClick={() => notify(`镜头 ${s.id} 已进入替换流程`)}>替换</button></article>)}</div></section>
      <div className="result-actions"><button className="ghost-button" onClick={() => navigate("prompts")}>← 返回修改提示词</button><button className="ghost-button" onClick={() => notify("视频延长任务已创建")}>＋ 延长视频</button><button className="primary-button" onClick={() => notify("结果 v2 已保存到项目历史")}>保存为新版本</button></div>
    </div>
  );
}

function History({ navigate, notify }: { navigate: (v: View) => void; notify: (s: string) => void }) {
  const [query, setQuery] = useState("");
  const projects = [
    ["8秒陶瓷咖啡短片","产品广告","分析完成","5","Mock Adapter","今天 09:42","3"],
    ["海岸旅行宣传片","旅行宣传","生成中","8","Veo","昨天 18:20","2"],
    ["电动概念车发布","汽车短片","草稿","—","Kling 2.1","7月 28日","0"],
    ["夏日气泡水电商片","电商展示","已完成","6","Runway","7月 26日","4"],
  ].filter(p => p[0].includes(query));
  return (
    <div className="history-page">
      <div className="filter-row"><div className="search"><span>⌕</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索项目名称…" /></div><select><option>全部状态</option><option>已完成</option><option>分析中</option></select><select><option>全部类型</option><option>产品广告</option><option>汽车短片</option></select><button className="ghost-button" onClick={() => notify("已按更新时间排序")}>↕ 最新更新</button></div>
      <div className="history-table"><header><span>项目</span><span>状态</span><span>镜头</span><span>使用模型</span><span>更新时间</span><span>生成次数</span><span /></header>{projects.map((p, i) => <article key={p[0]}><div><div className={`mini-cover c${i}`}><FilmFrame shot={(i % 5) + 1} /></div><span><b>{p[0]}</b><small>{p[1]} · 00:08</small></span></div><span><Pill tone={p[2] === "已完成" || p[2] === "分析完成" ? "good" : p[2] === "生成中" ? "warn" : "default"}>{p[2]}</Pill></span><span>{p[3]}</span><span>{p[4]}</span><span>{p[5]}</span><span>{p[6]}</span><span className="table-actions"><button onClick={() => notify(`${p[0]}已收藏`)}>☆</button><button onClick={() => { navigate(i === 0 ? "shots" : "projects"); }}>打开</button><button onClick={() => notify(`已复制项目：${p[0]}`)}>⧉</button><button onClick={() => notify(`已导出项目：${p[0]}`)}>↓</button></span></article>)}</div>
      {projects.length === 0 && <div className="empty-state"><span>⌕</span><h3>没有匹配的项目</h3><p>试试更短的关键词或清除筛选。</p><button className="ghost-button" onClick={() => setQuery("")}>清除搜索</button></div>}
    </div>
  );
}

function Models({ notify }: { notify: (s: string) => void }) {
  const models = [["MotionDNA Mock Adapter","演示适配器","已启用","无需密钥"],["Kling 2.1","textToVideo · imageToVideo","未配置","KLING_API_KEY"],["Google Veo","textToVideo · extendVideo","未配置","GOOGLE_VEO_API_KEY"],["Runway Gen-4","imageToVideo · extendVideo","未配置","RUNWAY_API_KEY"]];
  return <div className="settings-page"><div className="settings-intro"><div><Pill tone="purple">ADAPTER LAYER</Pill><h2>视频模型适配器</h2><p>业务流程不绑定单一厂商；未配置密钥时自动使用 Mock Adapter。</p></div><button className="primary-button" onClick={() => notify("自定义适配器表单已打开")}>＋ 添加适配器</button></div><div className="model-grid">{models.map((m, i) => <article key={m[0]}><header><span className={`model-logo m${i}`}>{i === 0 ? "M" : ["K","V","R"][i-1]}</span><div><h3>{m[0]}</h3><p>{m[1]}</p></div><Pill tone={i === 0 ? "good" : "default"}>{m[2]}</Pill></header><dl><div><dt>API 密钥环境变量</dt><dd>{m[3]}</dd></div><div><dt>支持时长</dt><dd>{i === 0 ? "5—60 秒" : "5—10 秒"}</dd></div><div><dt>首尾帧</dt><dd>{i === 2 ? "不支持" : "支持"}</dd></div><div><dt>负面提示词</dt><dd>支持</dd></div></dl><footer><button className="ghost-button" onClick={() => notify(i === 0 ? "Mock Adapter 连接正常" : `${m[0]} 需要配置环境变量`)}>测试连接</button><button className="text-button" onClick={() => notify(`${m[0]} 配置面板已打开`)}>配置 →</button></footer></article>)}</div><section className="adapter-interface"><div><h3>统一 Adapter 接口</h3><Pill tone="good">类型安全</Pill></div><pre>{`interface VideoModelAdapter {\n  textToVideo(input: GenerationInput): Promise<Task>;\n  imageToVideo(input: ImageGenerationInput): Promise<Task>;\n  startEndFrameVideo(input: FramePairInput): Promise<Task>;\n  extendVideo(input: ExtendInput): Promise<Task>;\n  getTaskStatus(taskId: string): Promise<TaskStatus>;\n  cancelTask(taskId: string): Promise<void>;\n  downloadResult(taskId: string): Promise<Blob>;\n}`}</pre></section></div>;
}

function Settings({ notify }: { notify: (s: string) => void }) {
  return <div className="settings-page narrow"><div className="settings-nav"><button className="active">个人资料</button><button>隐私与数据</button><button>通知</button><button>语言与外观</button><button>账单与用量</button></div><div className="settings-card"><h2>个人资料</h2><div className="profile-row"><span className="avatar large">M</span><div><b>Mia Chen</b><p>mia@motionstudio.cn</p></div><button className="ghost-button" onClick={() => notify("头像上传已进入演示流程")}>更换头像</button></div><div className="two-cols"><label>显示名称<input defaultValue="Mia Chen" /></label><label>工作室<input defaultValue="Motion Studio" /></label></div><label>界面语言<select defaultValue="简体中文"><option>简体中文</option><option>English</option></select></label><hr /><h2>隐私与视频数据</h2>{[["项目默认为私有","仅你可以查看上传视频和生成结果"],["不使用我的视频训练公共模型","此开关默认开启且不会被静默修改"],["分析完成后自动删除原始视频","当前保留 30 天，可随时立即删除"],["高相似度生成提醒","当内容差异度低于 70% 时阻止提交"]].map((x, i) => <label className="switch-line" key={x[0]}><span><b>{x[0]}</b><small>{x[1]}</small></span><input type="checkbox" defaultChecked={i !== 2} onChange={() => notify(`${x[0]}设置已更新`)} /></label>)}<div className="form-actions"><button className="ghost-button" onClick={() => notify("设置更改已撤销")}>取消</button><button className="primary-button" onClick={() => notify("账户设置已保存")}>保存更改</button></div></div></div>;
}

function Admin({ notify }: { notify: (s: string) => void }) {
  return <div className="admin-page"><div className="stats-row"><article><span>今日活跃用户</span><b>128</b><small>↑ 12.4%</small></article><article><span>分析任务</span><b>346</b><small>成功率 97.2%</small></article><article><span>生成任务</span><b>219</b><small>平均 48 秒</small></article><article><span>安全提醒</span><b>07</b><small>2 条待复核</small></article></div><div className="admin-grid"><section><div className="card-head"><h3>任务吞吐</h3><select><option>最近 7 天</option></select></div><div className="bar-chart">{[42,56,48,72,66,89,78,62,92,81,69,87].map((v,i) => <i key={i} style={{ height: `${v}%` }}><b /></i>)}</div><footer><span><i className="dot purple" />视频分析</span><span><i className="dot amber" />视频生成</span></footer></section><section><div className="card-head"><h3>系统状态</h3><Pill tone="good">全部正常</Pill></div>{[["D1 数据库","12ms"],["R2 对象存储","38ms"],["分析任务队列","3 waiting"],["Mock Adapter","Online"],["内容安全服务","Online"]].map(x => <div className="status-row" key={x[0]}><span><i />{x[0]}</span><b>{x[1]}</b></div>)}</section></div><section className="audit-log"><div className="card-head"><h3>最近操作日志</h3><button className="text-button" onClick={() => notify("审计日志 CSV 已导出")}>导出日志 ↓</button></div><header><span>时间</span><span>用户</span><span>操作</span><span>资源</span><span>结果</span></header>{[["10:42:18","mia@motionstudio.cn","删除原始视频","PRJ-240730-01","成功"],["10:38:04","system","内容差异度检查","GEN-MD-240730","通过"],["10:31:42","leo@studio.cn","重试镜头分析","SHOT-04","成功"],["10:28:09","system","适配器降级","TASK-8291","Mock"],["10:19:55","admin@motiondna.ai","更新模型配额","Kling 2.1","成功"]].map(r => <div key={r[0]}>{r.map((c,i) => <span key={i}>{i===4?<Pill tone={c==="通过"||c==="成功"?"good":"warn"}>{c}</Pill>:c}</span>)}</div>)}</section></div>;
}
