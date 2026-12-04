---

id: small-bodies
title: 太阳系小天体轨道
kind: measured
scales: [solar]
order: 1
data: { version: 2026-12-04-3235626f }
summary: 约 13.7 万个较亮的小行星（绝对星等 H < 15.5）以及全部已知的木星特洛伊群、半人马型与海王星外天体的轨道根数，在显卡上按开普勒运动实时推算位置。
sources:

- cite: JPL Small-Body Database (NASA/JPL-Caltech)
  url: https://ssd.jpl.nasa.gov/tools/sbdb_query.html
  license: 公开数据

---

通过 JPL 小天体数据库查询接口取得：已编号、绝对星等 H < 15.5（直径大约 3 千米以上）的小行星，加上全部已知的木星特洛伊群、半人马型小天体与海王星外天体。较暗的小天体（包括绝大多数近地小行星）不在其中（`pipeline/datasets/small-bodies/`）。每条记录是历元时刻的密切轨道根数；浏览器在显卡上按二体开普勒运动推算任意时刻的位置，不计行星摄动，几十年内的误差对这样的示意图可以忽略。
