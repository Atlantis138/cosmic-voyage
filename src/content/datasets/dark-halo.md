---

id: dark-halo
title: 银河系暗物质晕
kind: derived
scales: [galaxy]
order: 4
summary: 按 McMillan（2017）银河系质量模型推算的暗物质晕，画成以银心为中心的朦胧的雾。
sources:

- cite: McMillan (2017), The mass distribution and gravitational potential of the Milky Way, MNRAS 465, 76
  url: https://doi.org/10.1093/mnras/stw2759
  license: 论文参数
- cite: Ou, Eilers, Necib & Frebel (2024), The dark matter profile of the Milky Way inferred from its circular velocity curve, MNRAS 528, 693（不同的结论，见“局限”）
  url: https://arxiv.org/abs/2303.12838
  license: 论文

---

## 是什么

恒星和气体的引力不足以让银河系外侧转得这么快，也拉不住远处的球状星团和卫星星系；多出来的质量不发光，称为暗物质。它分布在一个比银盘大得多、大致呈球形的“晕”里，总质量远大于全部恒星。

## 这里的处理

暗物质没有被直接看到，它的分布是推算出来的。这里用 McMillan（2017）的银河系质量模型：他用旋转曲线、射电脉泽的视差与运动、太阳附近恒星的运动等数据，拟合出一个球对称的 NFW 型暗物质晕，特征半径约 2 万秒差距。画面中每个像素的亮度是视线穿过的暗物质总量，所以中心最亮、向外渐淡；在约 23 万秒差距（模型的维里半径附近）处柔和地截止。为了不让中心变成一个亮点，最里面约 1.5 千秒差距抹平。默认关闭，在几万秒差距以上的视野里显示。

## 局限

- 晕的形状没有定论。近年几项研究（用 GD-1、人马座星流与倾斜的恒星晕）认为它是三轴的、相对银盘倾斜十几到三十几度，但各家给出的轴比与倾角不一致，这里取球形。
- 晕有多重也有争议：Gaia DR3 的几项研究发现银河系外侧转速下降得比预期快，推出的暗物质晕质量（约 2×10¹¹ 倍太阳质量，Ou 等 2024）只有 McMillan 模型（约 1.3×10¹² 倍）的几分之一。
- 晕的外边界并不清楚，大麦哲伦云的引力还在晕里拖出了尾迹，这些都没有画出来。
