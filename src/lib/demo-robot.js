// 内置演示由 URDF 原生几何组成。启动预览和加载示例使用同一台机械臂。
const colors = {
  shell: '0.79 0.86 0.92 1',
  alloy: '0.43 0.52 0.64 1',
  graphite: '0.10 0.13 0.19 1',
  inset: '0.18 0.25 0.34 1',
  signal: '0.16 0.71 0.77 1',
};
const acrossY = [Math.PI / 2, 0, 0];
const alongX = [0, Math.PI / 2, 0];

function visual(shape, xyz, color, rpy = [0, 0, 0]) {
  return '    <visual><origin xyz="' + xyz.join(' ') + '" rpy="' + rpy.join(' ') +
    '"/><geometry>' + shape + '</geometry><material name="' + color + '"/></visual>';
}

const box = (size, xyz, color, rpy) => visual('<box size="' + size.join(' ') + '"/>', xyz, color, rpy);
const cylinder = (radius, length, xyz, color, rpy) =>
  visual('<cylinder radius="' + radius + '" length="' + length + '"/>', xyz, color, rpy);

// 紧固件沿轴承圆周排列，安装面与关节轴方向一致。
const bolts = (count, radius, place, rotation) => Array.from({ length: count }, (_, index) => {
  const angle = index * Math.PI * 2 / count;
  const xyz = place(radius * Math.cos(angle), radius * Math.sin(angle));
  return cylinder(0.014, 0.012, xyz, 'graphite', rotation);
});

const base = [
  cylinder(0.32, 0.062, [0, 0, 0.034], 'graphite'),
  cylinder(0.30, 0.035, [0, 0, 0.080], 'alloy'),
  cylinder(0.238, 0.046, [0, 0, 0.112], 'inset'),
  cylinder(0.22, 0.012, [0, 0, 0.139], 'signal'),
  cylinder(0.20, 0.026, [0, 0, 0.156], 'graphite'),
  ...bolts(8, 0.268, (x, y) => [x, y, 0.102]),
];

const tower = [
  cylinder(0.184, 0.070, [0, 0, 0.038], 'shell'),
  cylinder(0.147, 0.255, [0, 0, 0.202], 'inset'),
  cylinder(0.157, 0.028, [0, 0, 0.144], 'alloy'),
  cylinder(0.15, 0.018, [0, 0, 0.160], 'signal'),
  ...[-1, 1].flatMap(side => [
    box([0.21, 0.060, 0.34], [0, side * 0.134, 0.270], 'shell'),
    cylinder(0.133, 0.060, [0, side * 0.134, 0.425], 'shell', acrossY),
    cylinder(0.104, 0.018, [0, side * 0.173, 0.425], 'inset', acrossY),
    cylinder(0.074, 0.017, [0, side * 0.186, 0.425], 'alloy', acrossY),
    ...bolts(6, 0.086, (x, z) => [x, side * 0.183, 0.425 + z], acrossY),
  ]),
];

const boom = [
  cylinder(0.094, 0.22, [0, 0, 0], 'graphite', acrossY),
  box([0.74, 0.143, 0.112], [0.43, 0, 0], 'inset'),
  ...[-1, 1].flatMap(side => [
    box([0.74, 0.050, 0.140], [0.43, side * 0.086, 0], 'shell'),
    box([0.49, 0.010, 0.078], [0.42, side * 0.114, 0], 'alloy'),
    box([0.35, 0.008, 0.018], [0.42, side * 0.120, 0.018], 'signal'),
    ...[0.16, 0.70].map(x => cylinder(0.016, 0.013, [x, side * 0.117, 0], 'graphite', acrossY)),
  ]),
  cylinder(0.102, 0.21, [0.855, 0, 0], 'graphite', alongX),
  cylinder(0.105, 0.026, [0.925, 0, 0], 'signal', alongX),
  cylinder(0.113, 0.042, [0.955, 0, 0], 'shell', alongX),
];

const tool = [
  cylinder(0.053, 0.238, [0.055, 0, 0], 'alloy', alongX),
  cylinder(0.080, 0.052, [0.151, 0, 0], 'inset', alongX),
  box([0.082, 0.190, 0.100], [0.204, 0, 0], 'shell'),
  ...[-1, 1].flatMap(side => [
    box([0.16, 0.033, 0.057], [0.307, side * 0.084, 0], 'alloy', [0, 0, side * 0.20]),
    box([0.088, 0.046, 0.046], [0.413, side * 0.084, 0], 'graphite', [0, 0, -side * 0.50]),
    cylinder(0.019, 0.010, [0.235, side * 0.098, 0], 'signal', acrossY),
  ]),
];

export const DEMO_URDF = '<?xml version="1.0"?>\n<robot name="URDF Inspector Demo">\n' +
  Object.entries(colors).map(([name, rgba]) => '  <material name="' + name + '"><color rgba="' + rgba + '"/></material>').join('\n') +
  '\n' + [
    ['base_link', 2.4, '0.02 0.03 0.04', base],
    ['link_1', 1.1, '0.01 0.02 0.02', tower],
    ['link_2', 0.8, '0.01 0.02 0.02', boom],
    ['tool', 0.25, '0.002 0.002 0.002', tool],
  ].map(([name, mass, inertia, parts]) => {
    const [ixx, iyy, izz] = inertia.split(' ');
    return '  <link name="' + name + '">\n' +
      '    <inertial><mass value="' + mass + '"/><inertia ixx="' + ixx + '" ixy="0" ixz="0" iyy="' + iyy + '" iyz="0" izz="' + izz + '"/></inertial>\n' +
      parts.join('\n') + '\n  </link>';
  }).join('\n') +
  '\n' + [
    '  <joint name="joint_1" type="revolute"><parent link="base_link"/><child link="link_1"/><origin xyz="0 0 0.169"/><axis xyz="0 0 1"/><limit lower="-3.14" upper="3.14" effort="10" velocity="1.2"/></joint>',
    '  <joint name="joint_2" type="revolute"><parent link="link_1"/><child link="link_2"/><origin xyz="0 0 0.425"/><axis xyz="0 1 0"/><limit lower="-1.57" upper="1.57" effort="10" velocity="1.2"/></joint>',
    '  <joint name="joint_3" type="prismatic"><parent link="link_2"/><child link="tool"/><origin xyz="0.90 0 0"/><axis xyz="1 0 0"/><limit lower="0" upper="0.2" effort="10" velocity="0.1"/></joint>',
    '</robot>',
  ].join('\n');

// 预览姿态仅用于启动页，载入 URDF 后仍使用模型的零位。
export const START_POSE = { joint_1: 2.62, joint_2: -0.60, joint_3: 0.13 };
