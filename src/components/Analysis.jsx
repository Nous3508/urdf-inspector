import React, { useState, useMemo, useEffect, useRef } from 'react';
import { estimate } from '../lib/solid';
import { JointMotion } from './InspectionPanels';
import { gravity, movable, symmetry, workspacePoints } from '../lib/motion';

import { updateUrdfLinkInertia } from '../lib/urdf';
import './analysis.css';

// 将计算错误留在分析页，避免有缺陷的 URDF 令整个工作台不可用。
function attempt(fn) {
  try {
    return { value: fn() };
  } catch (error) {
    return { error: error.message };
  }
}

export function Motion({ report, values, change, selected, onSelect, setCloud }) {
  const tips = report.links.filter((l) => !report.joints.some((j) => j.parent === l.name));
  const [tip, setTip] = useState(tips[0]?.name);
  const [show, toggle] = useState(false);
  // 点云只随定义、末端和开关变化，拖动关节不重新采样。
  const cloud = useMemo(() => attempt(() => (show ? workspacePoints(report, tip) : null)), [show, report, tip]);
  useEffect(() => {
    setCloud(cloud.value);
    return () => setCloud(null);
  }, [cloud, setCloud]);
  const panel = useRef(null);
  const lastReadings = useRef(new WeakMap());
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // 单个定时器合并连续拖动，避免为每个关节或每帧创建动画。
    const timer = setTimeout(() => {
      const readings = lastReadings.current;
      for (const output of panel.current?.querySelectorAll('.analysis-joint output') ?? []) {
        const before = readings.get(output);
        if (before && before !== output.textContent) {
          output.animate?.([{ translate: '0 -2px', opacity: .72 }, { translate: '0 0', opacity: 1 }],
            { duration: 170, easing: 'ease-out' });
        }
        readings.set(output, output.textContent);
      }
    }, 90);
    return () => clearTimeout(timer);
  }, [values, report]);
  const loads = attempt(() => gravity(report, values));
  // 保留 URDF 定义顺序，选中时只改变当前行样式。
  const joints = report.joints.filter(movable);
  return (
    <div className="analysis-pane" ref={panel}>
      <h3>末端工作空间</h3>
      <div className="analysis-row">
        <select aria-label="末端 Link" value={tip} onChange={(e) => setTip(e.target.value)}>
          {tips.map((l) => (
            <option key={l.name}>{l.name}</option>
          ))}
        </select>
        <button disabled={!tip} aria-pressed={show} onClick={() => toggle(!show)}>
          {show ? '关闭' : '显示点云'}
        </button>
      </div>
      <p>{cloud.error || '末端 Link 原点 · 6000 个采样点，未排除碰撞。'}</p>
      <h3>关节试动</h3>
      <p>{loads.error || '静态重力补偿 · 基座 Z 向上，不含外载、摩擦和加速度。试动不写入文件。'}</p>
      {!joints.length && <p>模型没有可动关节</p>}
      {joints.map((j) => {
        const load = loads.value?.get(j.name);
        const linear = j.type === 'prismatic';
        const coupled = j.raw.querySelector('mimic');
        return (
          <section
            key={j.name}
            className="analysis-joint"
            aria-current={selected === j.name ? 'true' : undefined}
            onFocus={() => onSelect(j.name)}
            onClick={() => onSelect(j.name)}
          >
            <div className="analysis-row">
              <strong>{j.name}</strong>
              <output>
                {linear ? '推力' : '扭矩'}{' '}
                {Number.isFinite(load) ? load.toFixed(3) + (linear ? ' N' : ' N·m') : '数据不足'}
              </output>
            </div>
            {coupled ? (
              <p>随动关节</p>
            ) : (
              <JointMotion joint={j} value={values[j.name] ?? 0} onChange={(v) => {
                // 部分浏览器拖动滑块时不会触发焦点事件。
                if (selected !== j.name) onSelect(j.name);
                change(j.name, v);
              }} />
            )}
          </section>
        );
      })}
    </div>
  );
}

// 镜像参考平面由装配坐标系决定，不能仅根据左右命名推断。
export function Symmetry({ report, selectLink, selectJoint }) {
  const [axis, setAxis] = useState(0);
  const pairs = symmetry(report, axis);
  return (
    <section className="analysis-pane">
      <div className="analysis-row">
        <h3>左右对称检查</h3>
        <select aria-label="镜像平面" value={axis} onChange={(e) => setAxis(+e.target.value)}>
          {['YZ', 'XZ', 'XY'].map((p, i) => (
            <option key={p} value={i}>
              {p} 平面
            </option>
          ))}
        </select>
      </div>
      <p>按 L / R、left / right 配对。假设局部坐标系对应，差异仅供复核。</p>
      <p>
        {pairs.length} 对分组 · {pairs.filter((p) => p.diff.length).length} 项需复核
      </p>
      {pairs.map(({ l, r, diff }, i) => (
        <div className="analysis-pair" key={i}>
          {[l, r].filter(Boolean).map((x) => (
            <button key={x.name} onClick={() => (x.raw ? selectJoint(x.name) : selectLink(x.name))}>
              {x.name}
            </button>
          ))}
          <p>{diff.join('、') || '已检查字段一致'}</p>
        </div>
      ))}
    </section>
  );
}

export function Recalculate({ xml, link, index, path, urls, apply }) {
  const [state, set] = useState({});
  const run = async () => {
    set({ busy: true });
    try {
      set({ data: await estimate(xml, link, index, path, urls), xml });
    } catch (e) {
      set({ error: e.message });
    }
  };
  const data = state.xml === xml && state.data;
  return (
    <section className="analysis-pane">
      <button disabled={state.busy} onClick={run}>
        {state.busy ? '计算中…' : '重新计算惯量'}
      </button>
      <p>{state.error || '按当前质量和均匀密度估算，支持封闭 STL 和基本体，重叠部分重复计入。'}</p>
      {data && (
        <>
          <p>质心 · m　{data.centroid.map((x) => +x.toPrecision(6)).join(' / ')}</p>
          <p>惯量 · kg·m²（Link 轴向）</p>
          {data.inertia.map((x, i) => (
            <div className="analysis-row" key={i}>
              {['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'][i]}
              <output>{+x.toPrecision(7)}</output>
            </div>
          ))}
          <button
            onClick={() => {
              apply(
                updateUrdfLinkInertia(xml, link.name, {
                  mass: link.mass,
                  com: data.centroid,
                  inertia: data.inertia,
                  align: true,
                }),
                { affectsViewport: false },
              );
              set({});
            }}
          >
            写入质心和惯量
          </button>
        </>
      )}
    </section>
  );
}
