import { useImperativeHandle, useRef } from 'react';
import { Vector3 } from 'three';

// Z 向上，前视从 +X 看向原点，屏幕右侧为 +Y。切边和切角使用同一套方向。
const axes = [['后', '前'], ['左', '右'], ['底', '顶']];
// 沿用参考件的边长和切边。小尺寸下把切角略加宽，方便从正视图直接点选。
const half = 25;
const bevel = 8;
const trim = 5;

// 每个顶角留下六个顶点，形成八边形主面、矩形斜边、六边形切角。相邻面共用同一条边，投影和鼠标命中不需要两套算法。
function buildFaces() {
  const vertices = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    for (let face = 0; face < 3; face++) {
      for (let edge = 0; edge < 3; edge++) {
        if (edge === face) continue;
        const coordinates = [x, y, z].map((sign, i) => {
          const distance = i === face ? half : i === edge ? half - bevel : half - bevel - trim;
          return sign * distance;
        });
        vertices.push(new Vector3(...coordinates));
      }
    }
  }

  const faces = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const count = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (!count) continue;
    const normal = new Vector3(x, y, z);
    const plane = half + (count - 1) * (half - bevel) - (count === 3 ? trim : 0);
    const corners = vertices.filter(point => point.dot(normal) === plane);
    normal.normalize();
    const center = new Vector3().addScaledVector(normal, corners[0].dot(normal));
    const right = x || y ? new Vector3(-y, x, 0).normalize() : new Vector3(0, 1, 0);
    const up = new Vector3().crossVectors(normal, right);
    // 保存局部平面坐标，每帧只需更新可见面的 SVG 仿射变换。
    const points = corners.map(point => [point.dot(right), -point.dot(up)])
      .sort(([a,b], [c,d]) => Math.atan2(b, a) - Math.atan2(d, c))
      .map(pair => pair.join(',')).join(' ');
    const label = [x, y, z].map((sign, i) => sign ? axes[i][sign > 0 ? 1 : 0] : '').join('');
    faces.push({
      id: [x, y, z].join(','), normal, center, right, up, points,
      name: label + ['', '视图', '斜视图', '轴测图'][count],
      kind: ['', 'face', 'edge', 'corner'][count],
    });
  }
  return faces;
}

const faces = buildFaces();

// 与 WebGL 共用相机，在主场景实际绘制时刷新，不创建额外的渲染器或动画循环。
export default function ViewCube({ ref, onView }) {
  const svg = useRef(null);
  useImperativeHandle(ref, () => ({
    update(camera) {
      const group = svg.current;
      if (!group) return;
      const m = camera.matrixWorld.elements;
      const screenX = v => v.x * m[0] + v.y * m[1] + v.z * m[2];
      const screenY = v => -(v.x * m[4] + v.y * m[5] + v.z * m[6]);
      faces.forEach(({ normal, right, up, center }, index) => {
        const node = group.children[index];
        const facing = normal.x * m[8] + normal.y * m[9] + normal.z * m[10];
        // 凸多面体只显示朝向观察者的面，背面不能抢占点击。
        const visible = facing > 0.001;
        node.style.display = visible ? '' : 'none';
        if (visible) {
          const matrix = [screenX(right), screenY(right), -screenX(up), -screenY(up), screenX(center), screenY(center)];
          node.setAttribute('transform', 'matrix(' + matrix.join(' ') + ')');
          // 用视口左上方的固定光源区分各个切面，随镜头转动保持明暗连续。
          const light = 0.5 * facing - 0.35 * screenX(normal) - 0.7 * screenY(normal);
          node.style.setProperty('--shade', (42 + light * 38).toFixed(1) + '%');
        }
      });
    },
  }), []);

  return <svg ref={svg} className="view-cube" viewBox="-36 -36 72 72" role="group" aria-label="视图立方体">
    {faces.map(({ id, normal, name, kind, points }) => (
      <g key={id} data-direction={id} className={kind} role="button" tabIndex={0} aria-label={name}
        onClick={() => onView(normal)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onView(normal);
          }
        }}>
        <title>{name}</title>
        <polygon points={points} vectorEffect="non-scaling-stroke" />
      </g>
    ))}
  </svg>;
}
