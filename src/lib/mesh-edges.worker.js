import { BufferAttribute, BufferGeometry, EdgesGeometry } from 'three';

self.onmessage = ({ data: { positions, index, angle } }) => {
  // 只在后台准备折边顶点，场景、材质和 WebGL 对象均由视口管理。
  try {
    const source = new BufferGeometry();
    source.setAttribute('position', new BufferAttribute(positions, 3));
    if (index) source.setIndex(new BufferAttribute(index, 1));
    const edges = new EdgesGeometry(source, angle).getAttribute('position').array;
    self.postMessage({ edges }, [edges.buffer]);
  } catch {
    self.postMessage({ edges: null });
  }
};
