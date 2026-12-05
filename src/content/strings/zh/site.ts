// 站点页面（首页、文章、数据集、致谢）的界面文字
export const SITE = {
  name: '宇宙漫游',
  tagline: '从地球到宇宙微波背景',
  description:
    '一个三维科普站点：从地球出发，穿过太阳系、银河系和宇宙网，一直走到宇宙微波背景。每一颗星、每一个星系都放在实测的位置上，并讲述人类是怎样一级一级量出这些距离的。',
  exploreDescription:
    '在浏览器里从地球一路放大到宇宙微波背景：行星、近邻恒星、银河系、星系群与宇宙网，跟着 23 站导览走，或者自由漫游。',
  footer: '宇宙漫游 · 恒星、星系与小天体的位置来自公开的天文星表，各数据集的来源与许可见致谢页。',
  nav: { explore: '漫游', learn: '我们怎么知道', datasets: '数据集', credits: '致谢' },
  kind: { measured: '实测', derived: '推算', illustrative: '示意' } as Record<string, string>,
  kindText: {
    measured: '位置与亮度来自观测星表',
    derived: '由观测数据经模型推算',
    illustrative: '示意，只表达概念',
  } as Record<string, string>,
};
