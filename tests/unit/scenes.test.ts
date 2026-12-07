import { describe, expect, it } from 'vitest';
import { CHAPTERS, RAIL, SCENE_BY_ID, SCENES, type Scene, TOURS } from '../../src/content/scenes';
import { VIEWS as CV } from '../../src/content/strings/zh/cosmic';
import { VIEWS as GV } from '../../src/content/strings/zh/galaxy';
import { COSMIC_LAYERS } from '../../src/scales/cosmic/cosmic';
import { FOCUS_NEAR, GALAXY_LAYER_IDS, GALAXY_LAYERS_ON } from '../../src/scales/galaxy/galaxy';
import { NB_IDS, SOLAR_IDS } from '../../src/scales/solar/views';

const VIEW_IDS = new Set([...SOLAR_IDS, ...NB_IDS, ...Object.keys(GV), ...Object.keys(CV)]);
const COSMIC_IDS = new Set(Object.keys(CV));
const COSMIC_ON = COSMIC_LAYERS.filter((l) => !l.hidden && !l.off).map((l) => l.id);

/** the star or galaxy layers a scene shows */
const shown = (sc: Scene) =>
  sc.layers ?? [...(COSMIC_IDS.has(sc.view ?? sc.id) ? COSMIC_ON : GALAXY_LAYERS_ON), ...(sc.extra ?? [])];
/** the text of a scene, without its "how we know" part (that one may mention anything) */
const said = (sc: Scene) => `${sc.title} ${sc.text} ${sc.legend ?? ''}`;

describe('scenes', () => {
  it('have unique ids and existing views', () => {
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    for (const sc of SCENES) expect(VIEW_IDS, sc.id).toContain(sc.view ?? sc.id);
  });

  it('only name layers that exist', () => {
    const all = new Set([...GALAXY_LAYER_IDS, ...COSMIC_LAYERS.map((l) => l.id)]);
    for (const sc of SCENES) {
      for (const l of [...(sc.layers ?? []), ...(sc.extra ?? [])]) expect(all, `${sc.id}: ${l}`).toContain(l);
      for (const l of sc.focus ?? []) expect([...all, FOCUS_NEAR], `${sc.id}: ${l}`).toContain(l);
    }
  });

  it('focus on layers they show', () => {
    // the near-star focus takes the star-type layers (shown by default)
    for (const sc of SCENES) for (const l of sc.focus ?? []) expect([...shown(sc), FOCUS_NEAR], `${sc.id}: ${l}`).toContain(l);
  });

  // what a scene's text talks about must be in the picture
  const RULES: [RegExp, (sc: Scene) => boolean, string][] = [
    [/O、B 型星/, (sc) => shown(sc).includes('ob'), 'ob'],
    [/造父变星/, (sc) => shown(sc).includes('cep'), 'cep'],
    [/RR 天琴/, (sc) => shown(sc).includes('rr'), 'rr'],
    [/球状星团/, (sc) => shown(sc).includes('gc') || !GV[sc.view ?? sc.id], 'gc'],
    [/年轻疏散星团|年轻星团/, (sc) => shown(sc).includes('ocy'), 'ocy'],
    [/旋臂模型|拟合的旋臂/, (sc) => !!sc.galaxy?.model, 'model'],
    [/示意/, (sc) => !!sc.illus || !!sc.galaxy?.model || COSMIC_IDS.has(sc.view ?? sc.id), 'illus'],
  ];
  it('say in the legend what is only illustrated', () => {
    for (const sc of SCENES) {
      if (sc.illus) expect(sc.legend ?? '', `${sc.id} legend`).toMatch(/示意/);
      if (sc.galaxy?.model) expect(sc.legend ?? '', `${sc.id} legend`).toMatch(/示意|拟合的旋臂/);
    }
  });

  // the main text is about the universe; what the picture shows goes in the legend
  it('keep the picture out of the main text', () => {
    for (const sc of SCENES) expect(sc.text, sc.id).not.toMatch(/本站|画面|示意|图层|显示|抽样|按钮/);
  });

  for (const sc of SCENES)
    it(`${sc.id}: the picture matches the text`, () => {
      for (const [re, ok, what] of RULES) if (re.test(said(sc))) expect(ok(sc), `${sc.id} mentions ${what}`).toBe(true);
    });
});

describe('tours', () => {
  it('chapters run through every scene once, in order', () => {
    const all = CHAPTERS.flatMap((c) => TOURS[c.id].scenes);
    expect(all).toEqual(SCENES.map((s) => s.id));
  });
  it('the main tour goes from small to large', () => {
    const order = SCENES.map((s) => s.id);
    const g = TOURS.grand.scenes;
    for (const id of g) expect(SCENE_BY_ID[id], id).toBeTruthy();
    for (let i = 1; i < g.length; i++) expect(order.indexOf(g[i])).toBeGreaterThan(order.indexOf(g[i - 1]));
  });
  it('the scale rail has a scene for every power of ten', () => {
    expect(RAIL.map((r) => r.exp)).toEqual([-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const r of RAIL) expect(SCENE_BY_ID[r.scene], r.scene).toBeTruthy();
  });
});

describe('scene switches', () => {
  it('small-body groups a scene opens exist, and only solar scenes open them', () => {
    for (const sc of SCENES.filter((s) => s.solar)) {
      expect(sc.chapter, sc.id).toBe('solar');
      for (const g of sc.solar?.groups ?? []) expect(g >= 0 && g < 6, `${sc.id} group ${g}`).toBe(true);
    }
  });
  it('near-star emphasis is only asked for in the solar neighbourhood', () => {
    for (const sc of SCENES.filter((s) => s.near)) expect(sc.chapter, sc.id).toBe('local');
  });
});
