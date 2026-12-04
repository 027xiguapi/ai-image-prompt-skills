/**
 * 图片换光（relight）预设库：光型 → 可见特征 + 可复制提示词 + 本机近似参数。
 *
 * 同一份数据同时给前端（预设卡片、提示词预览）和服务端（/relight 拼提示词、
 * 本机近似换光）使用，不依赖 Node / 浏览器 API，保持纯数据 + 纯函数。
 * 术语与画面描述整理自 ai-lighting-director 光型目录，转写成面向生图模型的中文。
 */

export type RelightGroup = "portrait" | "scene" | "look";
export type RelightShape = "linear" | "backlight" | "center";

export type LightingPreset = {
  id: string;
  name: string;
  en: string;
  group: RelightGroup;
  /** 一眼辨认的可见特征 */
  cue: string;
  /** 适合的表达 */
  best: string;
  /** 筛选用：常见场景 / 影片类型 / 情绪，供光箱页的三个下拉框使用 */
  scenes: string[];
  genres: string[];
  emotions: string[];
  /** 可复制的光线片段 */
  prompt: string;
  /** 本机近似换光用的光源位置（归一化 0..1）与形状 */
  light: { x: number; y: number; shape: RelightShape };
  defaultIntensity: number;
  defaultWarmth: number;
};

export type RelightOptions = {
  intensity: number;
  warmth: number;
  note?: string;
};

const KEEP =
  "保持人物身份、五官结构、姿态、服装款式和原有构图不变，只改变照明；按新光源方向重建面部亮暗、鼻影、下颌影、投影、眼神光与镜面高光。优先利用底图已有的窗户、灯具和实景光源，没有时按画外光源处理，不新增可见道具或背景元素。";

export const LIGHTING_PRESETS: LightingPreset[] = [
  {
    id: "rembrandt",
    name: "伦勃朗光",
    en: "Rembrandt",
    group: "portrait",
    cue: "暗侧眼下留一块三角亮区，鼻影与颊影相接",
    best: "油画肖像、沉思、戏剧感",
    scenes: ["影棚", "旧房间", "工作室", "室内"],
    genres: ["剧情", "传记", "历史"],
    emotions: ["平静", "怀旧", "审美欣赏"],
    prompt:
      "主光从人物侧前上方照来，一侧脸颊充分受光，鼻影向另一侧延伸并与脸颊暗部连接，在背光侧眼睛下方保留一小块三角形亮区。暗侧回填较弱，三角亮区边缘随真实面部曲面变化，不画成贴在皮肤上的几何图案。",
    light: { x: 0.28, y: 0.18, shape: "linear" },
    defaultIntensity: 60,
    defaultWarmth: 8,
  },
  {
    id: "butterfly",
    name: "蝴蝶光",
    en: "Butterfly / Paramount",
    group: "portrait",
    cue: "鼻下居中短影，左右颧骨较对称",
    best: "好莱坞经典肖像、美妆",
    scenes: ["影棚", "明亮室内", "展厅"],
    genres: ["爱情", "喜剧", "歌舞"],
    emotions: ["审美欣赏", "喜悦", "爱慕"],
    prompt:
      "主光位于脸部正前方偏上，沿面部中轴向下照，左右颧骨获得较对称的塑形，鼻下出现居中、短小的蝴蝶状阴影，下颌下方留有层次。光位保持在脸前上方而不是正头顶，眼睛保留适量光感，不让鼻影延伸到嘴唇，也不把全部阴影填没。",
    light: { x: 0.5, y: 0.12, shape: "linear" },
    defaultIntensity: 48,
    defaultWarmth: 5,
  },
  {
    id: "loop",
    name: "环状光",
    en: "Loop lighting",
    group: "portrait",
    cue: "鼻侧短影与脸颊阴影分离",
    best: "自然立体人像、访谈",
    scenes: ["室内", "办公室", "会客室"],
    genres: ["剧情", "家庭", "纪录"],
    emotions: ["平静", "兴趣", "宽慰"],
    prompt:
      "主光从人物脸部侧前上方照来，在鼻子远离光源的一侧下方形成短小、微弯的鼻影；鼻影与脸颊暗部之间保留一段受光皮肤，不连接成伦勃朗三角区。近光侧面颊更亮，另一侧逐渐变暗，眼睛仍可辨，面部保持自然体积，不用过强正面补光把鼻影抹掉。",
    light: { x: 0.32, y: 0.2, shape: "linear" },
    defaultIntensity: 45,
    defaultWarmth: 0,
  },
  {
    id: "split",
    name: "分割光",
    en: "Split",
    group: "portrait",
    cue: "明暗交界接近面部中线，半脸亮半脸暗",
    best: "冲突、力量、强烈首屏",
    scenes: ["暗室", "走廊", "办公室"],
    genres: ["犯罪", "惊悚", "悬疑"],
    emotions: ["恐惧", "焦虑", "愤怒"],
    prompt:
      "主光置于人物面部的正侧方，使脸的一侧明显受光、另一侧进入深暗，明暗交界接近面部中线。保留鼻梁和真实骨骼造成的局部偏差，不将脸机械切成黑白平面；减少暗侧回填，保持清楚的半脸明暗关系。",
    light: { x: 0.06, y: 0.5, shape: "linear" },
    defaultIntensity: 78,
    defaultWarmth: 0,
  },
  {
    id: "clamshell",
    name: "蛤壳光",
    en: "Clamshell",
    group: "portrait",
    cue: "前上主光加前下弱补，鼻下阴影轻",
    best: "美妆、清透肖像",
    scenes: ["影棚", "明亮室内", "白色房间"],
    genres: ["爱情", "喜剧", "家庭"],
    emotions: ["喜悦", "宽慰", "爱慕"],
    prompt:
      "以前上方宽大柔光作为主光，在脸部前下方加入较弱的柔和反射补光，减轻鼻下和下颌阴影，同时保留颧骨与脸型转折。面部明亮、肤质细腻但有真实纹理，下方补光不强于主光，不产生向上主导的诡异阴影。",
    light: { x: 0.5, y: 0.22, shape: "linear" },
    defaultIntensity: 32,
    defaultWarmth: 6,
  },
  {
    id: "broad",
    name: "宽光",
    en: "Broad",
    group: "portrait",
    cue: "三分之四侧脸中，镜头所见较宽那侧受光",
    best: "开放、饱满的脸部展示",
    scenes: ["室内", "家中", "会客室"],
    genres: ["剧情", "家庭", "纪录"],
    emotions: ["平静", "兴趣", "满足"],
    prompt:
      "沿用人物现有三分之四侧脸朝向，让镜头看见面积较大的近侧脸颊获得主光，较窄的远侧脸保留阴影。照明重点由机位与脸部朝向共同决定，保留面部结构，不用改变脸宽或拉伸五官制造效果。",
    light: { x: 0.3, y: 0.3, shape: "linear" },
    defaultIntensity: 52,
    defaultWarmth: 0,
  },
  {
    id: "short",
    name: "窄光",
    en: "Short",
    group: "portrait",
    cue: "三分之四侧脸中，较窄的远侧脸受光",
    best: "轮廓塑形、暗部占比更大",
    scenes: ["暗室", "旧房间", "工作室"],
    genres: ["剧情", "悬疑", "传记"],
    emotions: ["平静", "悲伤", "怀旧"],
    prompt:
      "沿用人物现有三分之四侧脸朝向，将主光落在镜头看见面积较小的远侧脸颊，面积较大的近侧脸留在阴影中，突出面部体积。明暗交界顺应鼻梁与颧骨，不改变五官几何，不把窄光写成横穿双眼的细条光带。",
    light: { x: 0.74, y: 0.28, shape: "linear" },
    defaultIntensity: 62,
    defaultWarmth: 0,
  },
  {
    id: "top",
    name: "顶光",
    en: "Top lighting",
    group: "portrait",
    cue: "头顶与朝上表面先亮，眼窝、鼻下、下颌更暗",
    best: "权力、压迫、神秘、雕塑感",
    scenes: ["机械室", "工业通道", "电梯"],
    genres: ["惊悚", "科幻", "犯罪"],
    emotions: ["恐惧", "敬畏", "焦虑"],
    prompt:
      "主光位于主体正上方并向下照射，头顶、额头上部、鼻梁及肩部朝上的表面受光，眉骨在眼窝投下明显阴影，鼻下与下颌形成向下的暗部。限制正面回填，让亮面集中、暗部深沉，背景低于主体亮度，同时保留需要辨认的局部形体。",
    light: { x: 0.5, y: 0.02, shape: "linear" },
    defaultIntensity: 68,
    defaultWarmth: -4,
  },
  {
    id: "rim",
    name: "侧逆光 / 轮廓光",
    en: "Rim / Back-side",
    group: "portrait",
    cue: "一侧发丝、面部外缘和肩缘亮起，正面仍暗",
    best: "主体与背景分离、登场感",
    scenes: ["街道", "夜外景", "舞台"],
    genres: ["犯罪", "科幻", "动作"],
    emotions: ["敬畏", "兴奋", "入迷"],
    prompt:
      "受控光源位于人物侧后方，掠过一侧发丝、可见面部外缘和肩缘，形成不连续、有厚薄变化的亮边；人物正面及另一侧保持较暗，仅保留与环境相符的微弱回填。亮边只出现在朝向光源的一侧，不给全身画一条均匀发光描边。",
    light: { x: 0.16, y: 0.24, shape: "backlight" },
    defaultIntensity: 58,
    defaultWarmth: -8,
  },
  {
    id: "window",
    name: "自然窗光",
    en: "Window light",
    group: "scene",
    cue: "靠窗一侧亮、背窗一侧渐暗，阴影过渡柔和",
    best: "安静、亲近、室内人物塑形",
    scenes: ["卧室", "咖啡馆", "明亮室内", "旧房间"],
    genres: ["剧情", "家庭", "爱情"],
    emotions: ["平静", "宽慰", "怀旧"],
    prompt:
      "宽大的窗面位于人物侧前方，漫射光照亮靠窗面颊、鼻梁一侧与近窗衣袖，面部亮暗过渡柔和；背窗侧明显较暗，保留少量轮廓和织物细节。室内背景比人物更暗，保留可辨识的空间层次，光线集中于需要强调的区域。",
    light: { x: 0.2, y: 0.35, shape: "linear" },
    defaultIntensity: 42,
    defaultWarmth: -6,
  },
  {
    id: "sunset",
    name: "日落逆光",
    en: "Golden-hour backlight",
    group: "scene",
    cue: "低位太阳在主体后方，受光轮廓与投影方向一致",
    best: "怀旧、温暖、离别或开阔感",
    scenes: ["水边", "户外", "山坡", "草地"],
    genres: ["爱情", "剧情", "西部"],
    emotions: ["怀旧", "浪漫", "悲伤"],
    prompt:
      "低位暖色太阳位于主体后侧，背光照亮发丝与朝向光源的肩缘，主体正面由较弱天空或环境反射托住，保持背光关系。投影方向与太阳位置一致，亮边只出现在受光外缘，不用均匀正面补光把逆光重新照成人像。",
    light: { x: 0.2, y: 0.62, shape: "backlight" },
    defaultIntensity: 55,
    defaultWarmth: 42,
  },
  {
    id: "lowkey",
    name: "低调侧光",
    en: "Low-key side",
    group: "scene",
    cue: "一侧受光，另一侧明显变暗，背景保留少量空间线索",
    best: "紧张、孤独、悬疑、坚决",
    scenes: ["昏暗室内", "密谈空间", "酒馆", "车内"],
    genres: ["犯罪", "悬疑", "惊悚"],
    emotions: ["焦虑", "恐惧", "悲伤"],
    prompt:
      "主光从侧方受控照入，一侧脸颊和衣物折面明亮，另一侧进入明显阴影，背景只保留少量可辨识的亮区来区分前后层次。暗侧按叙事需要保留细节，不靠整图降曝光代替塑形，受光区域仍有形体和高光层次。",
    light: { x: 0.14, y: 0.4, shape: "linear" },
    defaultIntensity: 82,
    defaultWarmth: -10,
  },
  {
    id: "neon",
    name: "夜景冷暖混光",
    en: "Neon mixed light",
    group: "scene",
    cue: "冷暖各有明确来源和覆盖区域，一个主导面部形体",
    best: "都市、孤独、冲突、生活感",
    scenes: ["街道", "城市", "夜景", "咖啡馆"],
    genres: ["犯罪", "科幻", "剧情"],
    emotions: ["焦虑", "渴望", "入迷"],
    prompt:
      "人物一侧受到街边暖色灯源的局部照射，另一侧仅被较弱的冷色环境光触及，两种颜色各自有明确方向和覆盖区域，主次不同。皮肤、衣物与已有反光表面回应对应光源，背景保持少量可辨识亮点和深暗空间，不用均匀青橙渐变覆盖整张脸。",
    light: { x: 0.24, y: 0.42, shape: "linear" },
    defaultIntensity: 66,
    defaultWarmth: 28,
  },
  {
    id: "candle",
    name: "烛火局部光",
    en: "Candlelight",
    group: "scene",
    cue: "近亮远暗，暖光集中于烛火附近",
    best: "历史氛围、私密关系、安静仪式感",
    scenes: ["火边", "旧房间", "餐桌", "酒馆"],
    genres: ["历史", "爱情", "剧情"],
    emotions: ["亲密渴望", "怀旧", "平静"],
    prompt:
      "以场景中已有蜡烛的位置作为照明依据，暖光集中于靠近烛火的脸颊、手部和桌面，远离烛火的区域逐渐变暗，背景保留很弱的层次。面部受光方向与蜡烛相对位置一致，烛焰与皮肤高光保留明暗差别，不以一支蜡烛均匀照亮整个房间。",
    light: { x: 0.5, y: 0.5, shape: "center" },
    defaultIntensity: 55,
    defaultWarmth: 46,
  },
  {
    id: "volumetric",
    name: "斜向体积光",
    en: "Volumetric light",
    group: "scene",
    cue: "可见光束穿过空间，亮区与投影方向一致",
    best: "空间尺度、神殿感、史诗氛围",
    scenes: ["洞穴", "巨大室内", "森林", "展厅"],
    genres: ["奇幻", "科幻", "冒险"],
    emotions: ["敬畏", "惊讶", "入迷"],
    prompt:
      "一道有明确来源的斜向光束穿过开口，照入带少量薄雾或悬浮微粒的空间；空气中可见光路，亮度沿路径和遮挡自然变化，地面或主体被照到的位置出现相应亮区。光束之外保持较暗空间层次，薄雾不过量，不生成悬空且无来源的发光柱。",
    light: { x: 0.32, y: 0.08, shape: "linear" },
    defaultIntensity: 64,
    defaultWarmth: 6,
  },
  {
    id: "hard",
    name: "硬光",
    en: "Hard light",
    group: "look",
    cue: "阴影边缘清楚，骨骼、折面和投影边界明确",
    best: "力量、骨骼线条、有设计感的投影",
    scenes: ["影棚", "暗室", "走廊"],
    genres: ["犯罪", "惊悚", "动作"],
    emotions: ["恐惧", "愤怒", "焦虑"],
    prompt:
      "使用面积较小、方向明确的硬主光从主体侧前上方照射，鼻影、下颌影及物体投影边界清楚，突出面部骨骼、衣物折面和材质起伏。受光处保留高光层次，暗侧回填按所需反差控制，不用柔化滤镜抹去阴影边缘，也不把硬光等同于全图过曝。",
    light: { x: 0.26, y: 0.24, shape: "linear" },
    defaultIntensity: 76,
    defaultWarmth: 0,
  },
  {
    id: "soft",
    name: "柔光",
    en: "Soft light",
    group: "look",
    cue: "明暗交界平滑过渡，有包裹感",
    best: "温柔对话、亲密关系、细腻材质",
    scenes: ["卧室", "花园", "明亮室内", "庭院"],
    genres: ["爱情", "家庭", "剧情"],
    emotions: ["平静", "亲密渴望", "宽慰"],
    prompt:
      "宽大的漫射光源从主体侧前方照来，面部和衣物的明暗交界平滑过渡，鼻影与下颌影边缘柔和，皮肤纹理自然可见。保留形体转折，避免均匀磨平全脸；需要柔光且强反差时显著减少暗侧回填，同时保持阴影边缘柔和。",
    light: { x: 0.3, y: 0.26, shape: "linear" },
    defaultIntensity: 28,
    defaultWarmth: 4,
  },
];

export const LIGHTING_GROUPS: { id: RelightGroup; title: string; note: string }[] = [
  { id: "portrait", title: "经典人像光型", note: "先选图案，再看光质、反差与颜色" },
  { id: "scene", title: "场景与氛围", note: "按空间里能合理出现的光源选" },
  { id: "look", title: "质感与视觉", note: "控制阴影边缘与反差，可与人像光型叠加" },
];

/**
 * 光箱页三个下拉框的候选词。
 * 顺序按「由常见到具体」排，实际展示时会剔掉没有任何光型命中的项，
 * 免得用户选到一个空结果。
 */
export const SCENE_OPTIONS = [
  "室内",
  "影棚",
  "明亮室内",
  "昏暗室内",
  "白色房间",
  "暗室",
  "旧房间",
  "巨大室内",
  "卧室",
  "办公室",
  "会客室",
  "走廊",
  "电梯",
  "车内",
  "工作室",
  "密谈空间",
  "家中",
  "咖啡馆",
  "酒馆",
  "餐馆",
  "餐桌",
  "火边",
  "展厅",
  "舞台",
  "剧场",
  "室外",
  "户外",
  "街道",
  "夜景",
  "夜外景",
  "日外景",
  "城市",
  "广场",
  "公园",
  "花园",
  "庭院",
  "树下",
  "山坡",
  "草地",
  "森林",
  "水边",
  "沙漠",
  "荒野",
  "洞穴",
  "机械室",
  "工业通道",
  "太空",
  "飞船",
  "灯塔",
  "船",
  "机场",
  "开阔地",
  "狭小空间",
];

export const GENRE_OPTIONS = [
  "剧情",
  "爱情",
  "喜剧",
  "犯罪",
  "惊悚",
  "恐怖",
  "悬疑",
  "科幻",
  "奇幻",
  "动作",
  "冒险",
  "战争",
  "西部",
  "历史",
  "传记",
  "歌舞",
  "家庭",
  "动画",
  "纪录",
  "实验",
];

export const EMOTION_OPTIONS = [
  "钦佩",
  "爱慕",
  "审美欣赏",
  "娱乐",
  "愤怒",
  "焦虑",
  "敬畏",
  "尴尬",
  "无聊",
  "平静",
  "困惑",
  "渴望",
  "厌恶",
  "共情之痛",
  "入迷",
  "兴奋",
  "恐惧",
  "惊骇",
  "兴趣",
  "喜悦",
  "怀旧",
  "宽慰",
  "浪漫",
  "悲伤",
  "满足",
  "亲密渴望",
  "惊讶",
];

/** 只保留真的有光型命中的候选词 */
export function optionsInUse(
  key: "scenes" | "genres" | "emotions",
  options: string[],
): string[] {
  const used = new Set<string>();
  for (const p of LIGHTING_PRESETS) for (const v of p[key]) used.add(v);
  return options.filter((o) => used.has(o));
}

export function presetById(id: string): LightingPreset | undefined {
  return LIGHTING_PRESETS.find((p) => p.id === id);
}

export function presetsInGroup(group: RelightGroup): LightingPreset[] {
  return LIGHTING_PRESETS.filter((p) => p.group === group);
}

/** 把光型片段、强度、冷暖与保留条件拼成一条可直接使用的编辑提示词 */
export function buildRelightPrompt(preset: LightingPreset, opts: RelightOptions): string {
  const parts = [preset.prompt.trim()];

  if (opts.intensity >= 70) {
    parts.push("保持较高明暗反差，暗面压低但保留必要的结构细节。");
  } else if (opts.intensity <= 35) {
    parts.push("降低明暗反差，暗面保留环境回填，阴影过渡保持柔和。");
  } else {
    parts.push("保持中等明暗反差，亮面和暗面都能看清结构。");
  }

  if (opts.warmth >= 20) {
    parts.push("整体光线略偏暖，受光处的肤色与高光呈暖调。");
  } else if (opts.warmth <= -20) {
    parts.push("整体光线略偏冷，阴影与背景呈冷调。");
  }

  const note = opts.note?.trim();
  if (note) parts.push(`额外要求：${note}。`);

  parts.push(KEEP);
  return parts.join(" ");
}

/** 服务端 / 前端共用：把任意数值收敛到整数区间 */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
